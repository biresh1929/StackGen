import { Router, Request, Response } from 'express';
import * as fs from 'fs/promises';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { readProject, writeProject } from '../../storage/projects';
import { appendMessageToConversation } from '../../storage/history';
import { readConfig } from '../../storage/config';
import { log } from '../../utils/logger';
import { backupFiles, restoreBackup, clearBackup } from '../../utils/backup';
import type { EmitFn } from '../websocket';
import type { ValidatedSpec, ValidatedField, ValidatedRelationship } from '../../validator';
import { generateDatabase } from '../../generators/database';
import { generateApi } from '../../generators/api';
import { toSnakeCase, tableNameFor, fieldToColumn } from '../../generators/shared';

// ── Types ──────────────────────────────────────────────────────────────────────

export interface SpecDelta {
  action: 'add-field' | 'remove-field' | 'update-field' | 'add-entity' | 'remove-entity' | 'add-relationship' | 'remove-relationship';
  entityName?: string;
  field?: { name: string; type: string; nullable?: boolean; unique?: boolean; values?: string[] };
  entity?: { name: string; fields: Array<{ name: string; type: string; nullable?: boolean; unique?: boolean }> };
  relationship?: { from: string; to: string; type: string };
}

export interface PlannedChange {
  id: string;
  category: 'field-add' | 'field-remove' | 'field-update' | 'entity-add' | 'entity-remove' | 'relationship-add' | 'relationship-remove' | 'route-add' | 'route-remove' | 'route-update' | 'other';
  label: string;
  description: string;
  isDestructive: boolean;
  destructiveTarget?: string;
  entity?: string;
  specDelta?: SpecDelta;
}

export interface ModifyPlan {
  changes: PlannedChange[];
  clarifyingQuestions: string[];
  originalRequest: string;
}

const SCHEMA_CATEGORIES = new Set([
  'field-add', 'field-remove', 'field-update',
  'entity-add', 'entity-remove',
  'relationship-add', 'relationship-remove'
]);

const ROUTE_CATEGORIES = new Set(['route-add', 'route-remove', 'route-update', 'other']);

// ── Groq helper ───────────────────────────────────────────────────────────────

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const MODEL = 'llama-3.3-70b-versatile';

async function callGroq(
  systemPrompt: string,
  userContent: string,
  apiKey: string,
  maxTokens = 2000
): Promise<unknown> {
  const response = await fetch(GROQ_URL, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent }
      ],
      temperature: 0,
      max_tokens: maxTokens,
      response_format: { type: 'json_object' }
    })
  });
  if (!response.ok) {
    throw new Error(`Groq error ${response.status}: ${await response.text()}`);
  }
  const data = await response.json() as { choices: Array<{ message: { content: string } }> };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error('Groq returned empty response');
  return JSON.parse(content);
}

// ── User-friendly error messages ─────────────────────────────────────────────

const VALID_FIELD_TYPES = new Set(['string', 'integer', 'boolean', 'float', 'datetime', 'enum', 'uuid', 'text']);
const VALID_REL_TYPES   = new Set(['one-to-one', 'one-to-many', 'many-to-many']);

function toUserFriendlyError(raw: string): string {
  const msg = raw.toLowerCase();

  if (msg.includes('could not cast') || msg.includes('invalid input syntax for type') || msg.includes('cannot cast type')) {
    return [
      'Data type conversion failed.',
      'Existing rows in the database contain values that cannot be converted to the new type (e.g. text like "hello" cannot become an integer).',
      'What to do: Use DB Explorer to update or clear the affected column\'s values first, then retry the modification.'
    ].join('\n\n');
  }

  if (msg.includes('foreign key constraint') || msg.includes('violates foreign key')) {
    return [
      'Cannot remove — another table still references this data.',
      'A foreign key constraint is preventing the deletion. Another entity has rows that point to this one.',
      'What to do: Remove the relationship between the entities first, then retry removing the entity.'
    ].join('\n\n');
  }

  if (msg.includes('column') && msg.includes('contains null values')) {
    return [
      'Cannot make column required — existing rows have no value.',
      'The column already exists with NULL values in some rows, so it cannot be made NOT NULL.',
      'What to do: Use DB Explorer to fill in values for existing rows, then retry.'
    ].join('\n\n');
  }

  if (msg.includes('already exists') && (msg.includes('relation') || msg.includes('table') || msg.includes('type'))) {
    return [
      'Already exists — no changes needed.',
      'A table or type with this name already exists in the database.',
      'What to do: If you want to modify an existing entity, use the Modify tab. If this is a new entity, choose a different name.'
    ].join('\n\n');
  }

  if ((msg.includes('column') || msg.includes('relation')) && msg.includes('does not exist')) {
    return [
      'Schema mismatch — expected column or table not found.',
      'The database schema does not match what StackGen expects. This can happen after a partially-applied migration.',
      'What to do: Check the current table structure in DB Explorer, then try the modification again with a fresh description.'
    ].join('\n\n');
  }

  if (msg.includes('api container failed to start')) {
    return [
      'API failed to restart after applying changes.',
      'The files were updated but the API service crashed on startup. All changes have been rolled back automatically.',
      'What to do: Check DB Explorer to confirm the database is intact, then try the modification again. If it keeps failing, try breaking your request into smaller steps.'
    ].join('\n\n');
  }

  if (msg.includes('syntax error') || msg.includes('py_compile') || msg.includes('syntaxerror')) {
    return [
      'Generated Python code has a syntax error.',
      'The code written for this modification contains invalid Python syntax.',
      'What to do: Try rephrasing your request more specifically, or break it into smaller individual steps.'
    ].join('\n\n');
  }

  if (msg.includes('migration failed')) {
    // Extract the meaningful part after "Migration failed:"
    const detail = raw.replace(/^Migration failed:\s*/i, '').split('\n')[0];
    return [
      'Database migration failed.',
      detail || 'An error occurred while applying the schema change to the database.',
      'What to do: Your changes have been rolled back. Check DB Explorer to confirm the database is intact, then try again.'
    ].join('\n\n');
  }

  // Fallback — still better than a raw stack trace
  return [
    'Modification could not be applied.',
    raw.split('\n').slice(0, 2).join(' ').slice(0, 300),
    'What to do: Your changes have been rolled back automatically. Try breaking the request into smaller steps.'
  ].join('\n\n');
}

// ── Plan output validator ─────────────────────────────────────────────────────

function validatePlanOutput(result: unknown): string[] {
  const errors: string[] = [];
  const r = result as { changes?: unknown[]; clarifyingQuestions?: unknown[] };
  if (!Array.isArray(r?.changes)) { errors.push('"changes" must be an array'); return errors; }

  for (const change of r.changes as PlannedChange[]) {
    if (!change.id)       errors.push(`A change is missing the "id" field`);
    if (!change.category) errors.push(`Change "${change.id}" missing "category"`);
    if (!change.label)    errors.push(`Change "${change.id}" missing "label"`);

    const d = change.specDelta;
    if (!d) continue;

    if (['add-field', 'remove-field', 'update-field'].includes(d.action)) {
      if (!d.entityName)   errors.push(`Change "${change.id}": specDelta missing entityName`);
      if (!d.field?.name)  errors.push(`Change "${change.id}": specDelta missing field.name`);
      if (d.field?.type && !VALID_FIELD_TYPES.has(d.field.type)) {
        errors.push(`Change "${change.id}": invalid field type "${d.field.type}". Must be one of: ${[...VALID_FIELD_TYPES].join(', ')}`);
      }
      if (d.field?.type === 'enum' && !d.field.values?.length) {
        errors.push(`Change "${change.id}": enum field requires a non-empty "values" array`);
      }
    }

    if (['add-entity', 'remove-entity'].includes(d.action)) {
      if (!d.entity?.name && !d.entityName) errors.push(`Change "${change.id}": specDelta missing entity name`);
    }

    if (['add-relationship', 'remove-relationship'].includes(d.action)) {
      if (!d.relationship?.from) errors.push(`Change "${change.id}": specDelta.relationship missing "from"`);
      if (!d.relationship?.to)   errors.push(`Change "${change.id}": specDelta.relationship missing "to"`);
      if (d.relationship?.type && !VALID_REL_TYPES.has(d.relationship.type)) {
        errors.push(`Change "${change.id}": invalid relationship type "${d.relationship.type}". Must be one of: ${[...VALID_REL_TYPES].join(', ')}`);
      }
    }
  }
  return errors;
}

// ── Spec delta application ────────────────────────────────────────────────────

function applySpecDeltas(spec: ValidatedSpec, changes: PlannedChange[]): ValidatedSpec {
  let updated = { ...spec, entities: [...spec.entities], relationships: [...spec.relationships] };

  for (const change of changes) {
    const d = change.specDelta;
    if (!d) continue;

    switch (d.action) {
      case 'add-field':
        updated.entities = updated.entities.map(e =>
          e.name === d.entityName
            ? { ...e, fields: [...e.fields, d.field as ValidatedField] }
            : e
        );
        break;

      case 'remove-field':
        updated.entities = updated.entities.map(e =>
          e.name === d.entityName
            ? { ...e, fields: e.fields.filter(f => f.name !== d.field?.name) }
            : e
        );
        break;

      case 'update-field':
        updated.entities = updated.entities.map(e =>
          e.name === d.entityName
            ? {
                ...e,
                fields: e.fields.map(f =>
                  f.name === d.field?.name ? { ...f, ...(d.field as Partial<ValidatedField>) } : f
                )
              }
            : e
        );
        break;

      case 'add-entity':
        if (d.entity) {
          updated.entities = [...updated.entities, {
            name: d.entity.name,
            fields: (d.entity.fields ?? []) as ValidatedField[]
          }];
        }
        break;

      case 'remove-entity':
        updated.entities = updated.entities.filter(e => e.name !== d.entityName);
        updated.relationships = updated.relationships.filter(
          r => r.from !== d.entityName && r.to !== d.entityName
        );
        break;

      case 'add-relationship':
        if (d.relationship) {
          updated.relationships = [...updated.relationships, d.relationship as ValidatedRelationship];
        }
        break;

      case 'remove-relationship':
        if (d.relationship) {
          updated.relationships = updated.relationships.filter(
            r => !(r.from === d.relationship!.from && r.to === d.relationship!.to)
          );
        }
        break;
    }
  }

  return updated;
}

// ── SQLAlchemy type string helper ─────────────────────────────────────────────

function saTypeStr(field: { type: string; values?: string[] }, entityName?: string, fieldName?: string): string {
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
      const enumName = entityName && fieldName
        ? `${toSnakeCase(entityName)}_${toSnakeCase(fieldName)}_enum`
        : 'unknown_enum';
      return `sa.Enum(${vals}, name='${enumName}')`;
    }
    default: return 'sa.Text()';
  }
}

// ── Deterministic migration generator ────────────────────────────────────────

function generateMigrationFromDeltas(
  changes: PlannedChange[],
  oldSpec: ValidatedSpec,
  newSpec: ValidatedSpec,
  headRevision: string,
  revisionId: string,
  migrationDesc: string
): string {
  const upgradeOps: string[] = [];
  const downgradeOps: string[] = [];

  for (const change of changes) {
    const d = change.specDelta;
    if (!d) continue;

    switch (d.action) {
      case 'add-field': {
        if (!d.entityName || !d.field) break;
        const table = tableNameFor(d.entityName);
        const col = fieldToColumn(d.field.name);
        // Always nullable=True when adding to an existing table — PostgreSQL cannot add
        // a NOT NULL column without a default value when rows already exist.

        if (d.field.type === 'enum') {
          const enumName = `${toSnakeCase(d.entityName)}_${col}_enum`;
          const vals = (d.field.values ?? []).map(v => `'${v}'`).join(', ');
          upgradeOps.push(`    ${enumName}_type = sa.Enum(${vals}, name='${enumName}')`);
          upgradeOps.push(`    ${enumName}_type.create(op.get_bind(), checkfirst=True)`);
          upgradeOps.push(`    op.add_column('${table}', sa.Column('${col}', sa.Enum(${vals}, name='${enumName}'), nullable=True))`);
          downgradeOps.push(`    op.drop_column('${table}', '${col}')`);
          downgradeOps.push(`    op.execute('DROP TYPE IF EXISTS ${enumName}')`);
        } else {
          const saType = saTypeStr(d.field, d.entityName, d.field.name);
          upgradeOps.push(`    op.add_column('${table}', sa.Column('${col}', ${saType}, nullable=True))`);
          downgradeOps.push(`    op.drop_column('${table}', '${col}')`);
        }
        break;
      }

      case 'remove-field': {
        if (!d.entityName || !d.field) break;
        const table = tableNameFor(d.entityName);
        const col = fieldToColumn(d.field.name);
        const oldEntity = oldSpec.entities.find(e => e.name === d.entityName);
        const oldField = oldEntity?.fields.find(f => f.name === d.field!.name);

        if (oldField?.type === 'enum') {
          const enumName = `${toSnakeCase(d.entityName)}_${col}_enum`;
          const vals = (oldField.values ?? []).map(v => `'${v}'`).join(', ');
          upgradeOps.push(`    op.drop_column('${table}', '${col}')`);
          upgradeOps.push(`    op.execute('DROP TYPE IF EXISTS ${enumName}')`);
          downgradeOps.push(`    ${enumName}_type = sa.Enum(${vals}, name='${enumName}')`);
          downgradeOps.push(`    ${enumName}_type.create(op.get_bind(), checkfirst=True)`);
          downgradeOps.push(`    op.add_column('${table}', sa.Column('${col}', sa.Enum(${vals}, name='${enumName}'), nullable=True))`);
        } else {
          const saType = oldField ? saTypeStr(oldField, d.entityName, oldField.name) : 'sa.Text()';
          upgradeOps.push(`    op.drop_column('${table}', '${col}')`);
          downgradeOps.push(`    op.add_column('${table}', sa.Column('${col}', ${saType}, nullable=True))`);
        }
        break;
      }

      case 'update-field': {
        if (!d.entityName || !d.field) break;
        const table = tableNameFor(d.entityName);
        const col = fieldToColumn(d.field.name);
        const oldEntity = oldSpec.entities.find(e => e.name === d.entityName);
        const oldField = oldEntity?.fields.find(f => f.name === d.field!.name);
        const nullable = d.field.nullable !== false;
        const newSaType = saTypeStr(d.field, d.entityName, d.field.name);
        const oldSaType = oldField ? saTypeStr(oldField, d.entityName, oldField.name) : 'sa.Text()';

        if (d.field.type === 'enum') {
          const enumName = `${toSnakeCase(d.entityName)}_${col}_enum`;
          const vals = (d.field.values ?? []).map(v => `'${v}'`).join(', ');
          if (oldField?.type === 'enum') {
            upgradeOps.push(`    op.execute('ALTER TYPE ${toSnakeCase(d.entityName)}_${col}_enum RENAME TO ${enumName}_old')`);
            upgradeOps.push(`    op.execute("CREATE TYPE ${enumName} AS ENUM(${(d.field.values ?? []).map(v => `'${v}'`).join(', ')})")`);
            upgradeOps.push(`    op.execute('ALTER TABLE ${table} ALTER COLUMN ${col} TYPE ${enumName} USING ${col}::text::${enumName}')`);
            upgradeOps.push(`    op.execute('DROP TYPE ${enumName}_old')`);
          } else {
            upgradeOps.push(`    op.drop_column('${table}', '${col}')`);
            upgradeOps.push(`    ${enumName}_type = sa.Enum(${vals}, name='${enumName}')`);
            upgradeOps.push(`    ${enumName}_type.create(op.get_bind(), checkfirst=True)`);
            upgradeOps.push(`    op.add_column('${table}', sa.Column('${col}', sa.Enum(${vals}, name='${enumName}'), nullable=${nullable ? 'True' : 'False'}))`);
          }
          downgradeOps.push(`    pass  # enum update downgrade not auto-generated`);
        } else {
          upgradeOps.push(`    op.alter_column('${table}', '${col}', existing_type=${oldSaType}, type_=${newSaType}, nullable=${nullable ? 'True' : 'False'})`);
          downgradeOps.push(`    op.alter_column('${table}', '${col}', existing_type=${newSaType}, type_=${oldSaType}, nullable=True)`);
        }
        break;
      }

      case 'add-entity': {
        if (!d.entity) break;
        const entity = newSpec.entities.find(e => e.name === d.entity!.name);
        if (!entity) break;
        const table = tableNameFor(entity.name);
        const colDefs: string[] = [
          `        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True)`
        ];

        for (const field of entity.fields.filter(f => !['id', 'createdAt', 'updatedAt'].includes(f.name))) {
          const col = fieldToColumn(field.name);
          const nullable = field.nullable !== false;
          if (field.type === 'enum') {
            const enumName = `${toSnakeCase(entity.name)}_${col}_enum`;
            const vals = (field.values ?? []).map(v => `'${v}'`).join(', ');
            upgradeOps.push(`    ${enumName}_type = sa.Enum(${vals}, name='${enumName}')`);
            upgradeOps.push(`    ${enumName}_type.create(op.get_bind(), checkfirst=True)`);
            colDefs.push(`        sa.Column('${col}', sa.Enum(${vals}, name='${enumName}'), nullable=${nullable ? 'True' : 'False'})`);
          } else {
            colDefs.push(`        sa.Column('${col}', ${saTypeStr(field, entity.name, field.name)}, nullable=${nullable ? 'True' : 'False'})`);
          }
        }

        colDefs.push(`        sa.Column('created_at', sa.DateTime(), nullable=False, server_default=sa.func.now())`);
        colDefs.push(`        sa.Column('updated_at', sa.DateTime(), nullable=False, server_default=sa.func.now())`);

        upgradeOps.push(`    op.create_table('${table}',\n${colDefs.join(',\n')}\n    )`);
        downgradeOps.push(`    op.drop_table('${table}')`);
        break;
      }

      case 'remove-entity': {
        const entityName = d.entityName ?? d.entity?.name;
        if (!entityName) break;
        const table = tableNameFor(entityName);
        const fkCol = `${toSnakeCase(entityName)}_id`;
        // Drop FK columns from any other entity that references this one
        for (const rel of oldSpec.relationships) {
          if (rel.to === entityName && rel.type !== 'many-to-many') {
            const refTable = tableNameFor(rel.from);
            upgradeOps.push(`    op.drop_column('${refTable}', '${fkCol}')`);
          }
          if (rel.from === entityName && rel.type !== 'many-to-many') {
            // The FK is on the "to" table pointing back to this entity
            const refTable = tableNameFor(rel.to);
            upgradeOps.push(`    op.drop_column('${refTable}', '${fkCol}')`);
          }
        }
        upgradeOps.push(`    op.drop_table('${table}')`);
        downgradeOps.push(`    pass  # entity removal cannot be automatically reversed`);
        break;
      }

      case 'add-relationship': {
        if (!d.relationship) break;
        const { from, to, type } = d.relationship;
        if (type === 'many-to-many') {
          const junc = `${toSnakeCase(from)}_${toSnakeCase(to)}`;
          upgradeOps.push(
            `    op.create_table('${junc}',\n` +
            `        sa.Column('${toSnakeCase(from)}_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('${tableNameFor(from)}.id'), primary_key=True),\n` +
            `        sa.Column('${toSnakeCase(to)}_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('${tableNameFor(to)}.id'), primary_key=True)\n` +
            `    )`
          );
          downgradeOps.push(`    op.drop_table('${junc}')`);
        } else {
          // one-to-many: FK lives on the "to" table (from has many to)
          const fkCol = `${toSnakeCase(from)}_id`;
          const toTable = tableNameFor(to);
          upgradeOps.push(`    op.add_column('${toTable}', sa.Column('${fkCol}', postgresql.UUID(as_uuid=True), sa.ForeignKey('${tableNameFor(from)}.id'), nullable=True))`);
          downgradeOps.push(`    op.drop_column('${toTable}', '${fkCol}')`);
        }
        break;
      }

      case 'remove-relationship': {
        if (!d.relationship) break;
        const { from, to, type } = d.relationship;
        if (type === 'many-to-many') {
          const junc = `${toSnakeCase(from)}_${toSnakeCase(to)}`;
          upgradeOps.push(`    op.drop_table('${junc}')`);
          downgradeOps.push(
            `    op.create_table('${junc}',\n` +
            `        sa.Column('${toSnakeCase(from)}_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('${tableNameFor(from)}.id'), primary_key=True),\n` +
            `        sa.Column('${toSnakeCase(to)}_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('${tableNameFor(to)}.id'), primary_key=True)\n` +
            `    )`
          );
        } else {
          const fkCol = `${toSnakeCase(from)}_id`;
          const toTable = tableNameFor(to);
          upgradeOps.push(`    op.drop_column('${toTable}', '${fkCol}')`);
          downgradeOps.push(`    op.add_column('${toTable}', sa.Column('${fkCol}', postgresql.UUID(as_uuid=True), nullable=True))`);
        }
        break;
      }
    }
  }

  return `"""${migrationDesc}

Revision ID: ${revisionId}
Revises: ${headRevision}
Create Date: ${new Date().toISOString()}

"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
import uuid

revision = '${revisionId}'
down_revision = '${headRevision}'
branch_labels = None
depends_on = None


def upgrade():
${upgradeOps.length ? upgradeOps.join('\n') : '    pass'}


def downgrade():
${downgradeOps.length ? downgradeOps.join('\n') : '    pass'}
`;
}

// ── Affected file resolver ────────────────────────────────────────────────────

function getAffectedFiles(changes: PlannedChange[]): { toRegenerate: string[]; toDelete: string[] } {
  const regen = new Set<string>();
  const del = new Set<string>();

  for (const change of changes) {
    const d = change.specDelta;
    if (!d) continue;

    switch (d.action) {
      case 'add-field':
      case 'remove-field':
      case 'update-field': {
        if (!d.entityName) break;
        const snake = toSnakeCase(d.entityName);
        regen.add(`app/models/${snake}.py`);
        regen.add(`app/schemas/${snake}.py`);
        regen.add(`app/routers/${snake}.py`);
        break;
      }
      case 'add-entity': {
        if (!d.entity) break;
        const snake = toSnakeCase(d.entity.name);
        regen.add(`app/models/${snake}.py`);
        regen.add(`app/schemas/${snake}.py`);
        regen.add(`app/routers/${snake}.py`);
        regen.add('app/models/__init__.py');
        regen.add('app/main.py');
        break;
      }
      case 'remove-entity': {
        const name = d.entityName ?? d.entity?.name;
        if (!name) break;
        const snake = toSnakeCase(name);
        del.add(`app/models/${snake}.py`);
        del.add(`app/schemas/${snake}.py`);
        del.add(`app/routers/${snake}.py`);
        regen.add('app/models/__init__.py');
        regen.add('app/main.py');
        break;
      }
      case 'add-relationship':
      case 'remove-relationship': {
        if (!d.relationship) break;
        const { from, to, type } = d.relationship;
        [from, to].forEach(name => {
          const snake = toSnakeCase(name);
          regen.add(`app/models/${snake}.py`);
        });
        if (type === 'many-to-many') {
          // Junction model file e.g. app/models/company_job.py
          regen.add(`app/models/${toSnakeCase(from)}_${toSnakeCase(to)}.py`);
          regen.add('app/models/__init__.py');
          regen.add('app/main.py');
        }
        if (d.action === 'remove-relationship' && type === 'many-to-many') {
          del.add(`app/models/${toSnakeCase(from)}_${toSnakeCase(to)}.py`);
          regen.delete(`app/models/${toSnakeCase(from)}_${toSnakeCase(to)}.py`);
        }
        break;
      }
    }
  }

  // Don't regenerate files marked for deletion
  for (const f of del) regen.delete(f);
  return { toRegenerate: [...regen], toDelete: [...del] };
}

// ── Alembic head revision reader ──────────────────────────────────────────────

async function getHeadRevision(outputPath: string): Promise<string> {
  const versionsDir = path.join(outputPath, 'alembic', 'versions');
  try {
    const files = (await fs.readdir(versionsDir)).filter(f => f.endsWith('.py'));
    const revisions: Record<string, string | null> = {};
    for (const file of files) {
      const content = await fs.readFile(path.join(versionsDir, file), 'utf8');
      const revMatch = content.match(/^revision\s*=\s*['"]([^'"]+)['"]/m);
      const downMatch = content.match(/^down_revision\s*=\s*(?:['"]([^'"]+)['"]|None)/m);
      if (revMatch) revisions[revMatch[1]] = downMatch?.[1] ?? null;
    }
    const allDownRevs = new Set(Object.values(revisions).filter(Boolean));
    const heads = Object.keys(revisions).filter(r => !allDownRevs.has(r));
    return heads[0] ?? Object.keys(revisions)[0] ?? '001';
  } catch { return '001'; }
}

// ── Router factory ────────────────────────────────────────────────────────────

export function createModifyRouter(emit: EmitFn) {
  const router = Router();

  // ── POST /:name/plan ─────────────────────────────────────────────────────────
  router.post('/:name/plan', async (req: Request, res: Response) => {
    const { request } = req.body as { request?: string };
    if (!request?.trim()) { res.status(400).json({ error: 'request is required' }); return; }

    const project = await readProject(req.params.name);
    if (!project) { res.status(404).json({ error: 'Project not found' }); return; }

    const config = await readConfig();
    if (!config?.groqApiKey) { res.status(401).json({ error: 'No Groq API key configured' }); return; }

    const systemPrompt = `You are a backend modification planner for FastAPI + PostgreSQL + SQLAlchemy projects.
Break the user's modification request into atomic changes.

Current project spec:
${JSON.stringify(project.validatedSpec, null, 2)}

FIELD TYPE RULES — type must be EXACTLY one of: string | integer | boolean | float | datetime | enum | uuid | text
RELATIONSHIP TYPE RULES — type must be EXACTLY one of: one-to-one | one-to-many | many-to-many

For each change return these fields:
- id: unique short string e.g. "c1", "c2"
- category: one of field-add | field-remove | field-update | entity-add | entity-remove | relationship-add | relationship-remove | route-add | route-remove | route-update | other
- label: short human label e.g. "Add priority field to Task"
- description: what changes in code
- isDestructive: true only if data is permanently lost (field removal, entity removal)
- destructiveTarget: plain English description of what is lost (only when isDestructive=true)
- entity: affected entity name (omit if not applicable)
- specDelta: REQUIRED for all schema changes, OMIT for route-only changes:
  - For field-add/remove/update: { action, entityName: "ExactEntityName", field: { name: "snake_case_name", type: "one_of_valid_types", nullable: true/false, values: ["v1","v2"] } }
  - For entity-add/remove: { action, entity: { name: "PascalCaseName", fields: [{name, type}] } }
  - For relationship-add/remove: { action, relationship: { from: "EntityName", to: "EntityName", type: "one_of_valid_types" } }

EXAMPLE — user says "Add a priority field to tasks with values low, medium, high":
{
  "changes": [{
    "id": "c1",
    "category": "field-add",
    "label": "Add priority field to Task",
    "description": "Add priority enum field to Task model, schema, and router filter params",
    "isDestructive": false,
    "entity": "Task",
    "specDelta": {
      "action": "add-field",
      "entityName": "Task",
      "field": { "name": "priority", "type": "enum", "nullable": true, "values": ["low", "medium", "high"] }
    }
  }],
  "clarifyingQuestions": []
}

If the request is ambiguous, populate clarifyingQuestions. If clear, clarifyingQuestions must be [].

Return JSON: { "changes": [...], "clarifyingQuestions": [] }`;

    try {
      let result = await callGroq(systemPrompt, request, config.groqApiKey, 1500) as {
        changes: PlannedChange[];
        clarifyingQuestions: string[];
      };

      // Validate output — retry once with error feedback if invalid
      const validationErrors = validatePlanOutput(result);
      if (validationErrors.length > 0) {
        log.warn(`Plan validation failed, retrying`, { errors: validationErrors });
        const fixPrompt = `${systemPrompt}\n\nYour previous response had these errors — fix them:\n${validationErrors.join('\n')}\n\nReturn the corrected JSON.`;
        result = await callGroq(fixPrompt, request, config.groqApiKey, 1500) as {
          changes: PlannedChange[];
          clarifyingQuestions: string[];
        };
      }

      const plan: ModifyPlan = {
        changes: result.changes ?? [],
        clarifyingQuestions: result.clarifyingQuestions ?? [],
        originalRequest: request
      };

      res.json({ ok: true, plan });
    } catch (err) {
      log.error(`Plan failed: ${err}`);
      res.status(500).json({ ok: false, error: String(err) });
    }
  });

  // ── POST /:name/apply ────────────────────────────────────────────────────────
  router.post('/:name/apply', async (req: Request, res: Response) => {
    const { plan } = req.body as { plan?: ModifyPlan };
    if (!plan?.changes?.length) { res.status(400).json({ error: 'plan is required' }); return; }

    const project = await readProject(req.params.name);
    if (!project) { res.status(404).json({ error: 'Project not found' }); return; }

    const config = await readConfig();
    if (!config?.groqApiKey) { res.status(401).json({ error: 'No Groq API key configured' }); return; }

    const outputPath = project.outputPath;
    res.json({ ok: true });

    runModification(plan, project.validatedSpec as ValidatedSpec, outputPath, req.params.name, config.groqApiKey, emit)
      .catch(err => log.error(`Modification failed: ${err}`));
  });

  return router;
}

// ── Core modification pipeline ────────────────────────────────────────────────

async function runModification(
  plan: ModifyPlan,
  currentSpec: ValidatedSpec,
  outputPath: string,
  projectName: string,
  apiKey: string,
  emit: EmitFn
): Promise<void> {
  const schemaChanges = plan.changes.filter(c => SCHEMA_CATEGORIES.has(c.category));
  const routeChanges = plan.changes.filter(c => ROUTE_CATEGORIES.has(c.category));
  const hasSchemaChange = schemaChanges.length > 0;
  const hasRouteChange = routeChanges.length > 0;

  let backedUpFiles: string[] = [];
  const allNewFileContents: Record<string, string> = {};
  let filesToDelete: string[] = [];
  let migrationPath: string | null = null;

  try {
    // ── Step 1: Identify ─────────────────────────────────────────────────────
    emit({ step: 'identifying', status: 'running', message: 'Identifying files to change...' });

    // Apply spec deltas up front to get the new target spec
    const newSpec = applySpecDeltas(currentSpec, plan.changes);

    if (hasSchemaChange) {
      const { toRegenerate, toDelete } = getAffectedFiles(schemaChanges);
      filesToDelete = toDelete;

      // Generate all files from both generators using the new spec
      const allGenerated = [...generateDatabase(newSpec), ...generateApi(newSpec)];

      for (const rel of toRegenerate) {
        const generated = allGenerated.find(f => f.filePath === rel);
        if (generated) allNewFileContents[rel] = generated.content;
      }

      // Generate migration deterministically
      const headRevision = await getHeadRevision(outputPath);
      const now = new Date();
      const ts = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}${String(now.getSeconds()).padStart(2,'0')}`;
      const desc = schemaChanges.map(c => c.label).join(', ').slice(0, 60);
      const slug = desc.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/, '');
      migrationPath = `alembic/versions/${ts}_${slug}.py`;
      allNewFileContents[migrationPath] = generateMigrationFromDeltas(
        schemaChanges, currentSpec, newSpec, headRevision, ts, desc
      );
    }

    // ── Step 2: Route-only changes via LLM ───────────────────────────────────
    if (hasRouteChange) {
      emit({ step: 'rewriting', status: 'running', message: 'Updating route files...' });

      const routeFilePaths = [...new Set(
        routeChanges.flatMap(c => c.entity ? [`app/routers/${toSnakeCase(c.entity)}.py`] : [])
      )];

      const routeContents: Record<string, string> = {};
      for (const rel of routeFilePaths) {
        try {
          routeContents[rel] = await fs.readFile(path.join(outputPath, rel), 'utf8');
        } catch { routeContents[rel] = '# file not found'; }
      }

      if (routeFilePaths.length > 0) {
        const desc = routeChanges.map((c, i) => `${i+1}. ${c.label}: ${c.description}`).join('\n');
        const filesBlock = Object.entries(routeContents)
          .map(([p, c]) => `### ${p}\n\`\`\`python\n${c}\n\`\`\``)
          .join('\n\n');

        const routePrompt = `You are a FastAPI expert updating route files.

Changes:
${desc}

Current files:
${filesBlock}

Return complete file contents (not diffs). Preserve all existing endpoints.
Return ONLY JSON: { "files": { "app/routers/entity.py": "full content" } }`;

        const result = await callGroq(routePrompt, 'Apply all route changes.', apiKey, 3000) as {
          files: Record<string, string>;
        };
        Object.assign(allNewFileContents, result.files ?? {});
      }

      emit({ step: 'rewriting', status: 'done', message: 'Route files updated' });
    }

    const totalFiles = Object.keys(allNewFileContents).length + filesToDelete.length;
    emit({ step: 'identifying', status: 'done', message: `${totalFiles} files to update` });

    if (totalFiles === 0) {
      emit({ step: 'modify-done', status: 'done', message: 'No file changes needed', modifiedFiles: [] });
      return;
    }

    // ── Step 3: Backup & write ────────────────────────────────────────────────
    // Don't backup migration files — they are new, rollback = delete them
    backedUpFiles = [
      ...Object.keys(allNewFileContents).filter(f => !f.startsWith('alembic/versions/')),
      ...filesToDelete
    ];
    await backupFiles(outputPath, backedUpFiles.filter(f => {
      // Only backup files that exist (skip newly created entity files)
      return true; // backupFiles handles missing files gracefully
    }));

    for (const [rel, content] of Object.entries(allNewFileContents)) {
      const fullPath = path.join(outputPath, rel);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, content, 'utf8');
    }
    for (const rel of filesToDelete) {
      await fs.unlink(path.join(outputPath, rel)).catch(() => {});
    }

    // ── Step 4: Migration ─────────────────────────────────────────────────────
    if (hasSchemaChange && migrationPath) {
      emit({ step: 'migrating', status: 'running', message: 'Running database migration...' });

      const migrate = spawnSync(
        'docker', ['compose', 'exec', '-T', 'api', 'alembic', 'upgrade', 'head'],
        { cwd: outputPath, stdio: 'pipe', timeout: 30_000 }
      );

      if (migrate.status !== 0) {
        const errOut = (migrate.stderr?.toString() ?? '') + (migrate.stdout?.toString() ?? '');
        throw new Error(`Migration failed: ${errOut}`);
      }

      emit({ step: 'migrating', status: 'done', message: 'Migration applied' });
    }

    // ── Step 5: Restart API ───────────────────────────────────────────────────
    emit({ step: 'restarting', status: 'running', message: 'Restarting API service...' });

    const restart = spawnSync(
      'docker', ['compose', 'restart', 'api'],
      { cwd: outputPath, stdio: 'pipe', timeout: 30_000 }
    );
    if (restart.status !== 0) throw new Error('Failed to restart API container');

    await sleep(3000);
    const health = spawnSync('docker', ['compose', 'ps', '--format', 'json'], {
      cwd: outputPath, stdio: 'pipe', timeout: 10_000
    });
    const psLines = (health.stdout?.toString() ?? '').split('\n').filter(l => l.trim().startsWith('{'));
    const services = psLines.map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    const apiService = services.find((s: Record<string, string>) =>
      (s.Service ?? s.Name ?? '').includes('api')
    );
    if (apiService) {
      const state = (apiService.State ?? apiService.status ?? '').toLowerCase();
      if (state !== 'running') throw new Error('API container failed to start after modification');
    }

    emit({ step: 'restarting', status: 'done', message: 'API restarted successfully' });

    // ── Step 6: Persist updated spec ──────────────────────────────────────────
    const project = await readProject(projectName);
    if (project) await writeProject({ ...project, validatedSpec: newSpec });

    await clearBackup(outputPath);

    const summary = plan.changes.map(c => c.label).join(', ');
    const displayFiles = Object.keys(allNewFileContents).filter(f => !f.startsWith('alembic/'));
    emit({
      step: 'modify-done',
      status: 'done',
      message: `Changes applied: ${summary}`,
      modifiedFiles: displayFiles
    });

    if (project?.conversationId) {
      await appendMessageToConversation(project.conversationId, {
        role: 'assistant',
        content: `Changes applied: ${summary}`,
        timestamp: new Date().toISOString(),
        type: 'modify-result',
        modifiedFiles: displayFiles
      });
    }

    log.success(`Modification complete: ${projectName}`, { changes: plan.changes.length });

  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.error(`Modification failed: ${msg}`);
    const friendlyMsg = toUserFriendlyError(msg);

    if (backedUpFiles.length > 0) {
      try {
        emit({ step: 'restarting', status: 'running', message: 'Rolling back changes...' });
        await restoreBackup(outputPath, backedUpFiles);
        // Also remove any new migration file
        if (migrationPath) await fs.unlink(path.join(outputPath, migrationPath)).catch(() => {});
        await clearBackup(outputPath);
        spawnSync('docker', ['compose', 'restart', 'api'], { cwd: outputPath, stdio: 'pipe', timeout: 30_000 });
      } catch (rollbackErr) {
        log.error(`Rollback failed: ${rollbackErr}`);
      }
    }

    emit({ step: 'modify-error', status: 'error', message: friendlyMsg });

    const projectForError = await readProject(projectName).catch(() => null);
    if (projectForError?.conversationId) {
      await appendMessageToConversation(projectForError.conversationId, {
        role: 'assistant',
        content: friendlyMsg,
        timestamp: new Date().toISOString(),
        type: 'modify-error'
      });
    }
  }
}

function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }
