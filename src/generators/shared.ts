import { ValidatedEntity, ValidatedRelationship, ValidatedField } from '../validator/types';

export { FileOutput } from '../utils/file-writer';

// ── Naming helpers ────────────────────────────────────────────────────────────

/**
 * Human-readable display name for an entity.
 * Strips reserved-word suffix (_) and inserts spaces before capitals.
 * e.g. "Class_" → "Class", "MembershipPlan" → "Membership Plan"
 */
export function displayName(entityName: string): string {
  return entityName
    .replace(/_+$/, '')                    // strip trailing _ (reserved word suffix)
    .replace(/([a-z])([A-Z])/g, '$1 $2'); // PascalCase → Title Case with spaces
}

/** PascalCase → snake_case */
export function toSnakeCase(s: string): string {
  return s
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/[-\s]+/g, '_')
    .toLowerCase();
}

/** snake_case plural table name for an entity */
export function tableNameFor(entityName: string): string {
  const snake = toSnakeCase(entityName).replace(/_+$/, ''); // strip trailing _ (reserved-word suffix)
  return pluralize(snake);
}

function pluralize(word: string): string {
  if (word.endsWith('y') && !/[aeiou]y$/.test(word)) return word.slice(0, -1) + 'ies';
  if (/(?:s|sh|ch|x|z)$/.test(word)) return word + 'es';
  return word + 's';
}

/** camelCase → snake_case for field names */
export function fieldToColumn(name: string): string {
  return toSnakeCase(name);
}

// ── Relationship helpers ──────────────────────────────────────────────────────

export interface EntityDeps {
  /** entities that must be created before this one (because this one has FKs to them) */
  dependsOn: string[];
}

/**
 * Topological sort of entities based on one-to-many FK dependencies.
 * Returns entity names in creation order (no-FK tables first).
 */
export function topoSort(
  entities: ValidatedEntity[],
  relationships: ValidatedRelationship[]
): string[] {
  // B depends on A when there's a one-to-many from A to B (B has FK column)
  const deps = new Map<string, Set<string>>();
  for (const e of entities) deps.set(e.name, new Set());

  for (const r of relationships) {
    if (r.type === 'one-to-many') {
      // "to" side gets FK → depends on "from"
      deps.get(r.to)?.add(r.from);
    }
    if (r.type === 'one-to-one') {
      deps.get(r.to)?.add(r.from);
    }
  }

  const visited = new Set<string>();
  const result: string[] = [];

  function visit(name: string) {
    if (visited.has(name)) return;
    visited.add(name);
    for (const dep of deps.get(name) ?? []) visit(dep);
    result.push(name);
  }

  for (const e of entities) visit(e.name);
  return result;
}

// ── SQLAlchemy type mapping ───────────────────────────────────────────────────

export function sqlalchemyType(field: ValidatedField, entityName: string): string {
  switch (field.type) {
    case 'string':   return 'String(255)';
    case 'text':     return 'Text';
    case 'integer':  return 'Integer';
    case 'float':    return 'Float';
    case 'boolean':  return 'Boolean';
    case 'datetime': return 'DateTime';
    case 'uuid':     return 'UUID(as_uuid=True)';
    case 'enum': {
      const vals = (field.values ?? []).map(v => `'${v}'`).join(', ');
      // Use table name + column name — guaranteed unique PostgreSQL enum type name, matches migration
      const enumName = `${tableNameFor(entityName)}_${toSnakeCase(field.name)}_enum`.replace(/-/g, '_');
      return `SAEnum(${vals}, name='${enumName}')`;
    }
    default: return 'String(255)';
  }
}

/** Python type annotation for a field */
export function pythonType(field: ValidatedField): string {
  switch (field.type) {
    case 'string':   return 'str';
    case 'text':     return 'str';
    case 'integer':  return 'int';
    case 'float':    return 'float';
    case 'boolean':  return 'bool';
    case 'datetime': return 'datetime';
    case 'uuid':     return 'uuid.UUID';
    case 'enum':     return 'str';
    default:         return 'str';
  }
}

/** Pydantic v2 field type annotation (Optional wrapping included elsewhere) */
export function pydanticType(field: ValidatedField): string {
  return pythonType(field);
}

/** FK column name for a relationship */
export function fkColumnName(fromEntity: string): string {
  return `${toSnakeCase(fromEntity).replace(/_+$/, '')}_id`;
}
