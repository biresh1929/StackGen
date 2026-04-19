import { ALL_FIELD_RESERVED, ENTITY_RESERVED } from './reservedWords';

/**
 * Convert any string to kebab-case.
 * e.g. "MyProject Name" → "my-project-name"
 */
export function toKebabCase(s: string): string {
  return s
    .replace(/([a-z])([A-Z])/g, '$1-$2')  // camelCase → camel-Case
    .replace(/[^a-z0-9]+/gi, '-')          // any non-alphanumeric run → hyphen
    .replace(/-+/g, '-')                   // collapse multiple hyphens
    .replace(/^-|-$/g, '')                 // strip leading/trailing hyphens
    .toLowerCase();
}

/**
 * Convert any string to PascalCase.
 * e.g. "my_entity" → "MyEntity", "my entity" → "MyEntity"
 */
export function toPascalCase(s: string): string {
  return s
    .replace(/[-_\s]+(.)/g, (_, c: string) => c.toUpperCase())
    .replace(/^(.)/, (c: string) => c.toUpperCase());
}

/**
 * Convert any string to camelCase.
 * e.g. "my_field" → "myField", "MyField" → "myField"
 */
export function toCamelCase(s: string): string {
  const pascal = toPascalCase(s);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

/**
 * Convert snake_case entity name to snake_case plural table name.
 * e.g. "UserProfile" → "user_profiles"
 */
export function toTableName(entityName: string): string {
  const snake = entityName
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .toLowerCase();
  return pluralize(snake);
}

function pluralize(word: string): string {
  if (word.endsWith('y') && !word.match(/[aeiou]y$/)) {
    return word.slice(0, -1) + 'ies';
  }
  if (word.endsWith('s') || word.endsWith('sh') || word.endsWith('ch') || word.endsWith('x') || word.endsWith('z')) {
    return word + 'es';
  }
  return word + 's';
}

/**
 * Truncate a string at a word boundary, max `max` characters.
 */
export function truncateAtWordBoundary(s: string, max: number): string {
  if (s.length <= max) return s;
  const truncated = s.slice(0, max);
  const lastHyphen = truncated.lastIndexOf('-');
  if (lastHyphen > 0) return truncated.slice(0, lastHyphen);
  return truncated;
}

export function isReservedField(name: string): boolean {
  return ALL_FIELD_RESERVED.has(name.toLowerCase());
}

export function isReservedEntity(name: string): boolean {
  return ENTITY_RESERVED.has(name.toLowerCase());
}

/**
 * Map common type aliases to canonical FieldType values.
 */
export function normalizeFieldType(raw: string): string {
  const aliases: Record<string, string> = {
    str: 'string',
    int: 'integer',
    number: 'integer',
    bigint: 'integer',
    smallint: 'integer',
    bool: 'boolean',
    double: 'float',
    decimal: 'float',
    date: 'datetime',
    timestamp: 'datetime',
    time: 'datetime',
    char: 'string',
    varchar: 'string',
    json: 'text',
    jsonb: 'text',
    dict: 'text'
  };
  return aliases[raw.toLowerCase()] ?? raw.toLowerCase();
}

export const VALID_FIELD_TYPES = new Set([
  'string', 'integer', 'boolean', 'float', 'datetime', 'enum', 'uuid', 'text'
]);
