import { ValidationError, ValidatedField, FieldType, PartialEntity } from '../types';
import { toCamelCase, isReservedField, normalizeFieldType, VALID_FIELD_TYPES } from '../utils';

const MAX_FIELDS = 20;

// System field names — not counted toward limit, not added here (done in systemFields.ts)
const SYSTEM_FIELD_NAMES = new Set(['id', 'createdAt', 'updatedAt', 'created_at', 'updated_at']);

export function validateFields(
  entity: PartialEntity & { fields?: unknown }
): { fields: ValidatedField[]; errors: ValidationError[] } {
  const errors: ValidationError[] = [];
  const entityName = entity.name;

  const entityRecord = entity as unknown as Record<string, unknown>;
  const rawFields = Array.isArray(entityRecord.fields)
    ? entityRecord.fields as unknown[]
    : [];

  // Filter to objects only
  let fields: ValidatedField[] = rawFields
    .filter(f => f && typeof f === 'object')
    .map(f => {
      const field = f as Record<string, unknown>;
      return {
        name: typeof field.name === 'string' ? field.name : '',
        type: 'string' as FieldType,
        unique: field.unique === true,
        nullable: field.nullable === true,
        values: Array.isArray(field.values) ? field.values.map(String) : undefined,
        _rawType: typeof field.type === 'string' ? field.type : 'string'
      };
    });

  // Convert field names to camelCase
  fields = fields.map(f => {
    const camel = toCamelCase(f.name);
    if (camel !== f.name && f.name !== '') {
      errors.push({
        field: `${entityName}.${f.name}`,
        message: `Field "${f.name}" on ${entityName} converted to camelCase.`,
        autoFixed: true,
        fixDescription: `Renamed to "${camel}"`
      });
    }
    return { ...f, name: camel };
  });

  // No duplicate field names (case-insensitive) — keep first
  const seen = new Map<string, boolean>();
  const deduped: typeof fields = [];
  for (const f of fields) {
    const key = f.name.toLowerCase();
    if (seen.has(key)) {
      errors.push({
        field: `${entityName}.${f.name}`,
        message: `Duplicate field "${f.name}" on ${entityName} — removed duplicate.`,
        autoFixed: true,
        fixDescription: `Removed duplicate "${f.name}"`
      });
    } else {
      seen.set(key, true);
      deduped.push(f);
    }
  }
  fields = deduped;

  // Fix reserved field names
  fields = fields.map(f => {
    if (isReservedField(f.name) && !SYSTEM_FIELD_NAMES.has(f.name)) {
      const fixed = f.name + '_';
      errors.push({
        field: `${entityName}.${f.name}`,
        message: `Field "${f.name}" on ${entityName} is a reserved word — renamed to "${fixed}".`,
        autoFixed: true,
        fixDescription: `Renamed to "${fixed}"`
      });
      return { ...f, name: fixed };
    }
    return f;
  });

  // Normalize types and validate
  fields = fields.map(f => {
    const rawType = (f as ValidatedField & { _rawType?: string })._rawType ?? 'string';
    const normalized = normalizeFieldType(rawType);

    if (!VALID_FIELD_TYPES.has(normalized)) {
      errors.push({
        field: `${entityName}.${f.name}`,
        message: `Unknown type "${rawType}" for field "${f.name}" on ${entityName} — defaulted to "string".`,
        autoFixed: true,
        fixDescription: `Set type to "string"`
      });
      return { ...f, type: 'string' as FieldType };
    }

    return { ...f, type: normalized as FieldType };
  });

  // Validate enum fields
  fields = fields.map(f => {
    if (f.type !== 'enum') return f;

    if (!f.values || f.values.length === 0) {
      errors.push({
        field: `${entityName}.${f.name}`,
        message: `Enum field "${f.name}" on ${entityName} has no values defined.`,
        autoFixed: false
      });
      return f;
    }

    if (f.values.length === 1) {
      errors.push({
        field: `${entityName}.${f.name}`,
        message: `Enum field "${f.name}" on ${entityName} has only 1 value — converted to string.`,
        autoFixed: true,
        fixDescription: `Changed type to "string"`
      });
      return { ...f, type: 'string' as FieldType, values: undefined };
    }

    // Ensure all values are strings
    const stringValues = f.values.map(v => String(v));
    return { ...f, values: stringValues };
  });

  // Remove system fields — they'll be added by systemFields.ts
  const customFields = fields.filter(f => !SYSTEM_FIELD_NAMES.has(f.name));

  // Cap at MAX_FIELDS (system fields don't count)
  if (customFields.length > MAX_FIELDS) {
    const dropped = customFields.slice(MAX_FIELDS).map(f => f.name).join(', ');
    errors.push({
      field: `${entityName}.fields`,
      message: `${entityName} has more than ${MAX_FIELDS} fields — kept first ${MAX_FIELDS}. Dropped: ${dropped}.`,
      autoFixed: true,
      fixDescription: `Kept first ${MAX_FIELDS} fields`
    });
    return { fields: customFields.slice(0, MAX_FIELDS), errors };
  }

  return { fields: customFields, errors };
}
