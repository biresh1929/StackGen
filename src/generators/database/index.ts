import { ValidatedSpec, ValidatedEntity, ValidatedField, ValidatedRelationship } from '../../validator/types';
import { FileOutput } from '../../utils/file-writer';
import {
  toSnakeCase, tableNameFor, fieldToColumn, sqlalchemyType,
  topoSort, fkColumnName
} from '../shared';

function deduplicateRelationships(rels: ValidatedRelationship[]): ValidatedRelationship[] {
  const seen = new Set<string>();
  return rels.filter(r => {
    const key = `${r.from}:${r.to}:${r.type}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function generateDatabase(spec: ValidatedSpec): FileOutput[] {
  const files: FileOutput[] = [];
  const order = topoSort(spec.entities, spec.relationships);

  // Sort entities in topological order
  const orderedEntities = order
    .map(name => spec.entities.find(e => e.name === name)!)
    .filter(Boolean);

  // Collect junction entities for many-to-many
  const junctionEntities = buildJunctionEntities(spec);

  // app/models/__init__.py — always include user (auth system depends on it)
  const allModelNames = [
    'user',
    ...orderedEntities.map(e => toSnakeCase(e.name)).filter(n => n !== 'user'),
    ...junctionEntities.map(j => j.moduleName)
  ];
  files.push({
    filePath: 'app/models/__init__.py',
    content: allModelNames.map(n => `from app.models.${n} import *  # noqa`).join('\n') + '\n'
  });

  // app/models/base.py
  files.push({
    filePath: 'app/models/base.py',
    content: `from sqlalchemy.orm import DeclarativeBase\n\n\nclass Base(DeclarativeBase):\n    pass\n`
  });

  // One model file per entity
  for (const entity of orderedEntities) {
    files.push({
      filePath: `app/models/${toSnakeCase(entity.name)}.py`,
      content: generateModelFile(entity, spec)
    });
  }

  // Junction table model files
  for (const junc of junctionEntities) {
    files.push({
      filePath: `app/models/${junc.moduleName}.py`,
      content: junc.content
    });
  }

  // alembic/env.py
  files.push({ filePath: 'alembic/env.py', content: generateAlembicEnv(spec) });

  // alembic.ini
  files.push({ filePath: 'alembic.ini', content: generateAlembicIni() });

  // alembic/versions/001_initial.py
  files.push({
    filePath: 'alembic/versions/001_initial.py',
    content: generateMigration(orderedEntities, junctionEntities, spec)
  });

  // scripts/__init__.py (needed for python -m scripts.seed)
  files.push({ filePath: 'scripts/__init__.py', content: '' });

  // scripts/seed.py
  files.push({ filePath: 'scripts/seed.py', content: generateSeed(orderedEntities, spec) });

  // entrypoint.sh
  files.push({ filePath: 'entrypoint.sh', content: generateEntrypoint(spec.projectName) });

  return files;
}

// ── Model file ────────────────────────────────────────────────────────────────

// Python reserved words that cannot be used as attribute names
const PYTHON_RESERVED = new Set([
  'false','none','true','and','as','assert','async','await','break','class',
  'continue','def','del','elif','else','except','finally','for','from',
  'global','if','import','in','is','lambda','nonlocal','not','or','pass',
  'raise','return','try','type','while','with','yield',
]);

// Produce a safe Python attribute name from an entity name
function relAttrName(entityName: string): string {
  const name = toSnakeCase(entityName).replace(/_+$/, '');
  return PYTHON_RESERVED.has(name) ? name + '_ref' : name;
}

function generateModelFile(entity: ValidatedEntity, spec: ValidatedSpec): string {
  const lines: string[] = [];
  const needsEnum = entity.fields.some(f => f.type === 'enum');

  // Deduplicate relationships — keep only the first of any (from, to, type) triple
  const dedupedRels = deduplicateRelationships(spec.relationships);

  // Build FK map: colName -> refTable for inbound rels (to=this entity)
  // This lets us add ForeignKey() to existing UUID fields that serve as FKs
  const inboundRels = dedupedRels.filter(
    r => r.to === entity.name && (r.type === 'one-to-many' || r.type === 'one-to-one')
  );
  const fkMap = new Map<string, string>(); // colName -> refTable
  for (const rel of inboundRels) {
    fkMap.set(fkColumnName(rel.from), tableNameFor(rel.from));
  }

  const needsUuid = entity.fields.some(f => f.type === 'uuid') || fkMap.size > 0 || inboundRels.length > 0;

  // Imports
  lines.push('from sqlalchemy import Column, String, DateTime, Boolean, Integer, Float, Text, ForeignKey' + (needsEnum ? ', Enum as SAEnum' : ''));
  if (needsUuid) lines.push('from sqlalchemy.dialects.postgresql import UUID');
  lines.push('from sqlalchemy.orm import relationship');
  lines.push('from app.models.base import Base');
  lines.push('import uuid');
  lines.push('import datetime');
  lines.push('');
  lines.push('');

  lines.push(`class ${entity.name}(Base):`);
  lines.push(`    __tablename__ = '${tableNameFor(entity.name)}'`);
  lines.push('');

  // Fields — pass fkMap so uuid FK fields get proper ForeignKey() constraints
  const existingCols = new Set(entity.fields.map(f => fieldToColumn(f.name)));
  for (const field of entity.fields) {
    const colName = fieldToColumn(field.name);
    const fkTable = fkMap.get(colName);
    lines.push('    ' + generateColumn(field, entity.name, fkTable));
  }

  // Add any FK columns that weren't already declared as entity fields
  for (const rel of inboundRels) {
    const colName = fkColumnName(rel.from);
    if (existingCols.has(colName)) continue; // already handled above with ForeignKey()
    const refTable = tableNameFor(rel.from);
    lines.push(`    ${colName} = Column(UUID(as_uuid=True), ForeignKey('${refTable}.id'), nullable=True)`);
  }

  // Relationship declarations — deduplicated, using clean attribute names
  const outboundOtM = dedupedRels.filter(r => r.from === entity.name && r.type === 'one-to-many');
  const inboundOtM  = dedupedRels.filter(r => r.to   === entity.name && r.type === 'one-to-many');
  const outboundOtO = dedupedRels.filter(r => r.from === entity.name && r.type === 'one-to-one');
  const inboundOtO  = dedupedRels.filter(r => r.to   === entity.name && r.type === 'one-to-one');
  const mtm = dedupedRels.filter(
    r => (r.from === entity.name || r.to === entity.name) && r.type === 'many-to-many'
  );

  const hasRels = outboundOtM.length || inboundOtM.length || outboundOtO.length || inboundOtO.length || mtm.length;
  if (hasRels) lines.push('');

  // Track used attribute names to avoid duplicates on the same model
  const usedAttrs = new Set<string>();

  for (const rel of outboundOtM) {
    const attrName = relAttrName(rel.to) + '_list';
    const backref  = relAttrName(entity.name);
    if (usedAttrs.has(attrName)) continue;
    usedAttrs.add(attrName);
    lines.push(`    ${attrName} = relationship('${rel.to}', back_populates='${backref}', lazy='select')`);
  }
  for (const rel of inboundOtM) {
    const attrName = relAttrName(rel.from);
    const backref  = relAttrName(rel.to) + '_list';
    if (usedAttrs.has(attrName)) continue;
    usedAttrs.add(attrName);
    lines.push(`    ${attrName} = relationship('${rel.from}', back_populates='${backref}', lazy='select')`);
  }
  for (const rel of outboundOtO) {
    const attrName = relAttrName(rel.to);
    const backref  = relAttrName(entity.name);
    if (usedAttrs.has(attrName)) continue;
    usedAttrs.add(attrName);
    lines.push(`    ${attrName} = relationship('${rel.to}', back_populates='${backref}', uselist=False)`);
  }
  for (const rel of inboundOtO) {
    const attrName = relAttrName(rel.from);
    const backref  = relAttrName(rel.to);
    if (usedAttrs.has(attrName)) continue;
    usedAttrs.add(attrName);
    lines.push(`    ${attrName} = relationship('${rel.from}', back_populates='${backref}', uselist=False)`);
  }
  const entityNameSet = new Set(spec.entities.map(e => e.name.toLowerCase()));
  for (const rel of mtm) {
    const other = rel.from === entity.name ? rel.to : rel.from;
    const attrName = relAttrName(other) + '_list';
    const backref  = relAttrName(entity.name) + '_list';
    const throughName = rel.through ?? `${rel.from}${rel.to}`;
    if (entityNameSet.has(throughName.toLowerCase())) continue; // through is a real entity
    if (usedAttrs.has(attrName)) continue;
    usedAttrs.add(attrName);
    const junctionTable = tableNameFor(throughName);
    lines.push(`    ${attrName} = relationship('${other}', secondary='${junctionTable}', back_populates='${backref}')`);
  }

  lines.push('');
  return lines.join('\n');
}

function generateColumn(field: ValidatedField, entityName: string, fkTable?: string): string {
  if (field.name === 'id') {
    return `id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, nullable=False)`;
  }
  if (field.name === 'createdAt') {
    return `created_at = Column(DateTime, nullable=False, default=datetime.datetime.utcnow)`;
  }
  if (field.name === 'updatedAt') {
    return `updated_at = Column(DateTime, nullable=False, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)`;
  }

  const colName = fieldToColumn(field.name);
  const saType = sqlalchemyType(field, entityName);

  // If this UUID field is a FK, inject ForeignKey() instead of default=uuid.uuid4
  if (field.type === 'uuid' && fkTable) {
    const nullable = field.nullable ? 'True' : 'True'; // FKs are always nullable=True to allow optional refs
    return `${colName} = Column(UUID(as_uuid=True), ForeignKey('${fkTable}.id'), nullable=${nullable})`;
  }

  let col = `${colName} = Column(${saType}`;
  if (field.unique) col += ', unique=True';
  col += field.nullable ? ', nullable=True' : ', nullable=False';
  if (field.type === 'boolean') col += ', default=False';
  if (field.type === 'uuid') col += ', default=uuid.uuid4';
  col += ')';
  return col;
}

// ── Junction entities (many-to-many) ──────────────────────────────────────────

interface JunctionEntity {
  moduleName: string;
  tableName: string;
  content: string;
  fromEntity: string;
  toEntity: string;
}

function buildJunctionEntities(spec: ValidatedSpec): JunctionEntity[] {
  const result: JunctionEntity[] = [];
  const entityNames = new Set(spec.entities.map(e => e.name.toLowerCase()));
  for (const rel of spec.relationships) {
    if (rel.type !== 'many-to-many') continue;
    const junctionName = rel.through ?? `${rel.from}${rel.to}`;
    // Skip if the junction is already a real entity — it has its own table
    if (entityNames.has(junctionName.toLowerCase())) continue;
    const moduleName = toSnakeCase(junctionName);
    const tableName = tableNameFor(junctionName);
    const fromCol = fkColumnName(rel.from);
    const toCol = fkColumnName(rel.to);
    const fromTable = tableNameFor(rel.from);
    const toTable = tableNameFor(rel.to);

    const content = [
      `from sqlalchemy import Column, ForeignKey, Table`,
      `from sqlalchemy.dialects.postgresql import UUID`,
      `from app.models.base import Base`,
      ``,
      ``,
      `${tableName} = Table(`,
      `    '${tableName}',`,
      `    Base.metadata,`,
      `    Column('${fromCol}', UUID(as_uuid=True), ForeignKey('${fromTable}.id'), primary_key=True),`,
      `    Column('${toCol}', UUID(as_uuid=True), ForeignKey('${toTable}.id'), primary_key=True),`,
      `)`,
      ``
    ].join('\n');

    result.push({ moduleName, tableName, content, fromEntity: rel.from, toEntity: rel.to });
  }
  return result;
}

// ── Alembic env ───────────────────────────────────────────────────────────────

function generateAlembicEnv(spec: ValidatedSpec): string {
  const modelImports = spec.entities
    .map(e => `from app.models.${toSnakeCase(e.name)} import *  # noqa`)
    .join('\n');

  return `import os
from logging.config import fileConfig
from sqlalchemy import engine_from_config, pool
from alembic import context
from app.models.base import Base
${modelImports}

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    url = os.environ['DATABASE_URL']
    context.configure(url=url, target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    url = os.environ['DATABASE_URL']
    configuration = config.get_section(config.config_ini_section, {})
    configuration['sqlalchemy.url'] = url
    connectable = engine_from_config(configuration, prefix='sqlalchemy.', poolclass=pool.NullPool)
    with connectable.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
`;
}

function generateAlembicIni(): string {
  return `[alembic]
script_location = alembic
prepend_sys_path = .

[loggers]
keys = root,sqlalchemy,alembic

[handlers]
keys = console

[formatters]
keys = generic

[logger_root]
level = WARN
handlers = console
qualname =

[logger_sqlalchemy]
level = WARN
handlers =
qualname = sqlalchemy.engine

[logger_alembic]
level = INFO
handlers =
qualname = alembic

[handler_console]
class = StreamHandler
args = (sys.stderr,)
level = NOTSET
formatter = generic

[formatter_generic]
format = %(levelname)-5.5s [%(name)s] %(message)s
datefmt = %H:%M:%S
`;
}

// ── Migration ─────────────────────────────────────────────────────────────────

function generateMigration(
  orderedEntities: ValidatedEntity[],
  junctionEntities: JunctionEntity[],
  spec: ValidatedSpec
): string {
  const lines: string[] = [
    `"""Initial migration`,
    ``,
    `Revision ID: 001`,
    `Revises:`,
    `Create Date: 2024-01-01 00:00:00.000000`,
    `"""`,
    `from alembic import op`,
    `import sqlalchemy as sa`,
    `from sqlalchemy.dialects import postgresql`,
    ``,
    `revision = '001'`,
    `down_revision = None`,
    `branch_labels = None`,
    `depends_on = None`,
    ``,
    ``,
    `def upgrade() -> None:`
  ];

  // Auth system always needs a users table — create it first if not already in entities
  const hasUser = orderedEntities.some(e => e.name.toLowerCase() === 'user');
  if (!hasUser) {
    lines.push(...USERS_TABLE_MIGRATION);
  }

  for (const entity of orderedEntities) {
    lines.push(...generateCreateTable(entity, spec));
  }

  // Junction tables after all entity tables
  for (const junc of junctionEntities) {
    lines.push(...generateJunctionTable(junc));
  }

  lines.push('');
  lines.push('');
  lines.push('def downgrade() -> None:');

  // Drop in reverse order
  for (const junc of [...junctionEntities].reverse()) {
    lines.push(`    op.drop_table('${junc.tableName}')`);
  }
  for (const entity of [...orderedEntities].reverse()) {
    lines.push(`    op.drop_table('${tableNameFor(entity.name)}')`);
  }
  if (!hasUser) {
    lines.push(`    op.drop_table('users')`);
  }
  lines.push('');

  return lines.join('\n');
}

// Always-present users table for auth (used when User is not a spec entity)
const USERS_TABLE_MIGRATION: string[] = [
  `    op.create_table('users',`,
  `        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),`,
  `        sa.Column('created_at', sa.DateTime(), nullable=False),`,
  `        sa.Column('updated_at', sa.DateTime(), nullable=False),`,
  `        sa.Column('email', sa.String(), nullable=False, unique=True),`,
  `        sa.Column('password_hash', sa.String(), nullable=False),`,
  `    )`
];

function generateCreateTable(entity: ValidatedEntity, spec: ValidatedSpec): string[] {
  const lines: string[] = [];
  const tableName = tableNameFor(entity.name);

  lines.push(`    op.create_table('${tableName}',`);

  for (const field of entity.fields) {
    lines.push('        ' + migrationColumn(field, entity.name) + ',');
  }

  // FK columns — deduplicated, skip if entity already has an explicit field with the same column name
  const existingCols = new Set(entity.fields.map(f => fieldToColumn(f.name)));
  const seenFkCols = new Set<string>();
  const inbound = deduplicateRelationships(spec.relationships).filter(
    r => r.to === entity.name && (r.type === 'one-to-many' || r.type === 'one-to-one')
  );
  for (const rel of inbound) {
    const colName = fkColumnName(rel.from);
    if (existingCols.has(colName) || seenFkCols.has(colName)) continue;
    seenFkCols.add(colName);
    const refTable = tableNameFor(rel.from);
    lines.push(`        sa.Column('${colName}', postgresql.UUID(as_uuid=True), sa.ForeignKey('${refTable}.id'), nullable=True),`);
  }

  lines.push(`    )`);
  return lines;
}

function migrationColumn(field: ValidatedField, entityName: string): string {
  if (field.name === 'id') {
    return `sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True)`;
  }
  if (field.name === 'createdAt') {
    return `sa.Column('created_at', sa.DateTime(), nullable=False)`;
  }
  if (field.name === 'updatedAt') {
    return `sa.Column('updated_at', sa.DateTime(), nullable=False)`;
  }

  const colName = fieldToColumn(field.name);
  const saType = migrationSaType(field, entityName);
  const nullable = field.nullable ? 'True' : 'False';
  return `sa.Column('${colName}', ${saType}, nullable=${nullable})`;
}

function migrationSaType(field: ValidatedField, entityName: string): string {
  switch (field.type) {
    case 'string':   return 'sa.String(255)';
    case 'text':     return 'sa.Text()';
    case 'integer':  return 'sa.Integer()';
    case 'float':    return 'sa.Float()';
    case 'boolean':  return 'sa.Boolean()';
    case 'datetime': return 'sa.DateTime()';
    case 'uuid':     return 'postgresql.UUID(as_uuid=True)';
    case 'enum': {
      const vals = (field.values ?? []).map(v => `'${v}'`).join(', ');
      // Use table name + column name to guarantee globally unique PostgreSQL enum type names
      const enumName = `${tableNameFor(entityName)}_${toSnakeCase(field.name)}_enum`.replace(/-/g, '_');
      return `sa.Enum(${vals}, name='${enumName}')`;
    }
    default: return 'sa.String(255)';
  }
}

function generateJunctionTable(junc: JunctionEntity): string[] {
  const fromCol = fkColumnName(junc.fromEntity);
  const toCol = fkColumnName(junc.toEntity);
  const fromTable = tableNameFor(junc.fromEntity);
  const toTable = tableNameFor(junc.toEntity);

  return [
    `    op.create_table('${junc.tableName}',`,
    `        sa.Column('${fromCol}', postgresql.UUID(as_uuid=True), sa.ForeignKey('${fromTable}.id'), primary_key=True),`,
    `        sa.Column('${toCol}', postgresql.UUID(as_uuid=True), sa.ForeignKey('${toTable}.id'), primary_key=True),`,
    `    )`
  ];
}

// ── Seed ──────────────────────────────────────────────────────────────────────

// Per-entity UUID pools — deterministic, 3 rows per entity, up to 10 entities
function entityUuidPool(entityIndex: number): [string, string, string] {
  const e = String(entityIndex + 1).padStart(4, '0');
  return [
    `${e}0001-0000-4000-8000-000000000000`,
    `${e}0002-0000-4000-8000-000000000000`,
    `${e}0003-0000-4000-8000-000000000000`,
  ];
}

function generateSeed(orderedEntities: ValidatedEntity[], spec: ValidatedSpec): string {
  // Build entity → UUID pool map for FK references
  const entityUuids: Record<string, [string, string, string]> = {};
  for (let i = 0; i < orderedEntities.length; i++) {
    entityUuids[orderedEntities[i].name] = entityUuidPool(i);
  }

  const lines: string[] = [
    `"""Seed database with realistic test data. Idempotent — safe to run multiple times."""`,
    `import sys, os`,
    `sys.path.insert(0, '/app')`,
    `import uuid`,
    `import datetime`,
    `from sqlalchemy import create_engine`,
    `from sqlalchemy.orm import sessionmaker`,
    `from app.models.base import Base`,
  ];

  for (const entity of orderedEntities) {
    lines.push(`from app.models.${toSnakeCase(entity.name)} import ${entity.name}`);
  }

  lines.push(``);
  lines.push(`engine = create_engine(os.environ['DATABASE_URL'])`);
  lines.push(`Session = sessionmaker(bind=engine)`);
  lines.push(``);
  lines.push(``);
  lines.push(`def seed():`);
  lines.push(`    session = Session()`);
  lines.push(`    try:`);

  for (const entity of orderedEntities) {
    lines.push(...generateEntitySeed(entity, entityUuids, spec));
  }

  lines.push(`        session.commit()`);
  lines.push(`        print('Seed complete — test data inserted.')`);
  lines.push(`    except Exception as e:`);
  lines.push(`        session.rollback()`);
  lines.push(`        print(f'Seed skipped (already seeded or error): {e}')`);
  lines.push(`    finally:`);
  lines.push(`        session.close()`);
  lines.push(``);
  lines.push(``);
  lines.push(`if __name__ == '__main__':`);
  lines.push(`    seed()`);
  lines.push(``);

  return lines.join('\n');
}

function generateEntitySeed(
  entity: ValidatedEntity,
  entityUuids: Record<string, [string, string, string]>,
  spec: ValidatedSpec
): string[] {
  const lines: string[] = [];
  const uuids = entityUuids[entity.name];
  const customFields = entity.fields.filter(
    f => !['id', 'createdAt', 'updatedAt'].includes(f.name)
  );
  // Deduplicate inbound rels; skip FK cols already declared as entity fields (they get seeded via seedValue)
  const existingSeedCols = new Set(customFields.map(f => fieldToColumn(f.name)));
  const seenSeedFkCols = new Set<string>();
  const inbound = deduplicateRelationships(spec.relationships).filter(
    r => r.to === entity.name && (r.type === 'one-to-many' || r.type === 'one-to-one')
  ).filter(rel => {
    const colName = fkColumnName(rel.from);
    if (existingSeedCols.has(colName) || seenSeedFkCols.has(colName)) return false;
    seenSeedFkCols.add(colName);
    return true;
  });

  lines.push(`        # ── ${entity.name} ──`);
  lines.push(`        if not session.query(${entity.name}).filter_by(id=uuid.UUID('${uuids[0]}')).first():`);

  for (let i = 0; i < 3; i++) {
    lines.push(`            session.add(${entity.name}(`);
    lines.push(`                id=uuid.UUID('${uuids[i]}'),`);

    for (const f of customFields) {
      lines.push(`                ${fieldToColumn(f.name)}=${seedValue(f, entity.name, i)},`);
    }

    // FK columns — reference parent entity row[i]
    for (const rel of inbound) {
      const colName = fkColumnName(rel.from);
      const parentUuids = entityUuids[rel.from];
      const parentUuid = parentUuids ? parentUuids[i % 3] : null;
      lines.push(`                ${colName}=${parentUuid ? `uuid.UUID('${parentUuid}')` : 'None'},`);
    }

    lines.push(`                created_at=datetime.datetime.utcnow() - datetime.timedelta(days=${(3 - i) * 5}),`);
    lines.push(`                updated_at=datetime.datetime.utcnow(),`);
    lines.push(`            ))`);
  }

  lines.push(``);
  return lines;
}

// ── Realistic fake data ────────────────────────────────────────────────────────

const FIRST_NAMES = ['Alice', 'Bob', 'Carol', 'David', 'Emma', 'Frank'];
const LAST_NAMES  = ['Johnson', 'Smith', 'Martinez', 'Lee', 'Wilson', 'Brown'];
const DOMAINS     = ['gmail.com', 'yahoo.com', 'outlook.com'];
const COMPANIES   = ['Acme Corp', 'Bright Ideas', 'CloudStack', 'DevHouse', 'EagleEye', 'FrontRow'];
const JOB_TITLES  = [
  'Build a React Dashboard', 'Design a Logo for Startup', 'Write API Documentation',
  'Develop Mobile App UI', 'Create Marketing Copy', 'Build E-commerce Backend',
];
const DESCRIPTIONS = [
  'Looking for an experienced professional to help with this project.',
  'Exciting opportunity to work on a cutting-edge product.',
  'High-quality work required with fast turnaround.',
];
const BIOS = [
  'Experienced professional with 5+ years in the field.',
  'Passionate about delivering high-quality solutions.',
  'Full-stack developer specializing in modern web technologies.',
];
const CITIES = ['New York', 'San Francisco', 'London'];

function seedValue(field: ValidatedField, _entityName: string, i: number): string {
  const col = toSnakeCase(field.name).toLowerCase();

  switch (field.type) {
    case 'enum': {
      const val = field.values?.[i % (field.values.length)] ?? field.values?.[0] ?? 'unknown';
      return `'${val}'`;
    }
    case 'boolean':  return i % 2 === 0 ? 'True' : 'False';
    case 'integer':
      if (col.includes('age'))    return String(25 + i * 7);
      if (col.includes('rating')) return String(i + 3);
      return String((i + 1) * 10);
    case 'float':
      if (col.includes('price') || col.includes('amount') || col.includes('bid'))
        return [49.99, 149.00, 299.50][i].toFixed(2);
      if (col.includes('budget'))  return [500.0, 1200.0, 3000.0][i].toFixed(2);
      if (col.includes('rate'))    return [45.0, 85.0, 120.0][i].toFixed(2);
      if (col.includes('salary'))  return [55000.0, 72000.0, 90000.0][i].toFixed(2);
      return ((i + 1) * 12.5).toFixed(2);
    case 'datetime':
      return `datetime.datetime.utcnow() - datetime.timedelta(days=${i * 10})`;
    case 'uuid':
      return `uuid.uuid4()`;
    case 'string':
    case 'text':
    default: {
      if (col === 'email' || col.includes('email'))
        return `'${FIRST_NAMES[i].toLowerCase()}.${LAST_NAMES[i].toLowerCase()}@${DOMAINS[i % DOMAINS.length]}'`;
      if (col.includes('password') || col.includes('hash'))
        return `'$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LewdBPj/RK3udFMkq'`;
      if (col === 'first_name')  return `'${FIRST_NAMES[i]}'`;
      if (col === 'last_name')   return `'${LAST_NAMES[i]}'`;
      if (col === 'name' || col.includes('full_name'))
        return `'${FIRST_NAMES[i]} ${LAST_NAMES[i]}'`;
      if (col === 'username')    return `'${FIRST_NAMES[i].toLowerCase()}${i + 1}'`;
      if (col.includes('company') || col.includes('org'))
        return `'${COMPANIES[i % COMPANIES.length]}'`;
      if (col === 'title' || col.includes('title'))
        return `'${JOB_TITLES[i % JOB_TITLES.length]}'`;
      if (col.includes('bio') || col.includes('about'))
        return `'${BIOS[i % BIOS.length]}'`;
      if (col.includes('description') || col.includes('detail') || col === 'content' || col.includes('letter'))
        return `'${DESCRIPTIONS[i % DESCRIPTIONS.length]}'`;
      if (col.includes('city'))    return `'${CITIES[i % CITIES.length]}'`;
      if (col.includes('country')) return `'${['USA', 'UK', 'Canada'][i % 3]}'`;
      if (col.includes('phone'))   return `'555-010${i + 1}'`;
      if (col.includes('url') || col.includes('website'))
        return `'https://example.com/${FIRST_NAMES[i].toLowerCase()}'`;
      if (col.includes('status'))  return `'active'`;
      const humanName = col.replace(/_/g, ' ');
      return `'${humanName} ${i + 1}'`;
    }
  }
}

// ── entrypoint.sh ─────────────────────────────────────────────────────────────

function generateEntrypoint(projectName: string): string {
  return `#!/bin/bash
set -e

echo "Waiting for PostgreSQL..."
until pg_isready -h db -U postgres -d ${projectName} -q; do
  sleep 1
done
echo "PostgreSQL is ready."

echo "Running migrations..."
alembic upgrade head

echo "Seeding database..."
python -m scripts.seed || echo "Seed skipped (already seeded or failed)"

echo "Starting API server..."
exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
`;
}
