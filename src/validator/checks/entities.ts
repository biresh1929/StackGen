import { ValidationError, PartialEntity, ValidatedField } from '../types';
import { toPascalCase, isReservedEntity } from '../utils';

const MAX_ENTITIES = 8;

export function validateEntities(
  raw: unknown
): { entities: PartialEntity[]; errors: ValidationError[] } {
  const errors: ValidationError[] = [];

  // Must be a non-empty array
  if (!Array.isArray(raw) || raw.length === 0) {
    errors.push({
      field: 'entities',
      message:
        'Could not detect any data entities in your description. ' +
        'Try: "A todo app with users and tasks"',
      autoFixed: false
    });
    return { entities: [], errors };
  }

  let entities: PartialEntity[] = raw
    .filter(e => e && typeof e === 'object')
    .map(e => ({
      name: typeof e.name === 'string' ? e.name : '',
      fields: [] as ValidatedField[]
    }));

  // Cap at MAX_ENTITIES
  if (entities.length > MAX_ENTITIES) {
    const dropped = entities.slice(MAX_ENTITIES).map(e => e.name).join(', ');
    errors.push({
      field: 'entities',
      message: `More than ${MAX_ENTITIES} entities detected — kept the first ${MAX_ENTITIES}. Dropped: ${dropped}.`,
      autoFixed: true,
      fixDescription: `Kept first ${MAX_ENTITIES} entities`
    });
    entities = entities.slice(0, MAX_ENTITIES);
  }

  // PascalCase names
  entities = entities.map(e => {
    const pascal = toPascalCase(e.name);
    if (pascal !== e.name) {
      errors.push({
        field: `entities.${e.name}`,
        message: `Entity name "${e.name}" converted to PascalCase.`,
        autoFixed: true,
        fixDescription: `Renamed to "${pascal}"`
      });
    }
    return { ...e, name: pascal };
  });

  // No duplicate names (case-insensitive) — keep first
  const seen = new Map<string, boolean>();
  const deduped: PartialEntity[] = [];
  for (const e of entities) {
    const key = e.name.toLowerCase();
    if (seen.has(key)) {
      errors.push({
        field: `entities.${e.name}`,
        message: `Duplicate entity name "${e.name}" — removed the duplicate.`,
        autoFixed: true,
        fixDescription: `Removed duplicate "${e.name}"`
      });
    } else {
      seen.set(key, true);
      deduped.push(e);
    }
  }
  entities = deduped;

  // No Python/SQLAlchemy reserved words
  entities = entities.map(e => {
    if (isReservedEntity(e.name)) {
      const fixed = e.name + '_';
      errors.push({
        field: `entities.${e.name}`,
        message: `Entity name "${e.name}" is a reserved word — renamed to "${fixed}".`,
        autoFixed: true,
        fixDescription: `Renamed to "${fixed}"`
      });
      return { ...e, name: fixed };
    }
    return e;
  });

  return { entities, errors };
}
