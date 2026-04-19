import { ValidationResult, ValidationError, RawSpec, PartialEntity } from './types';
import { validateProjectName } from './checks/projectName';
import { validateEntities } from './checks/entities';
import { validateFields } from './checks/fields';
import { validateRelationships } from './checks/relationships';
import { addSystemFields } from './checks/systemFields';

/**
 * Validate a raw spec from Groq.
 *
 * Runs ALL checks, collects ALL errors before returning.
 * Never stops at the first error.
 *
 * Auto-fixes where possible. Only returns valid:false when a hard error
 * cannot be automatically resolved.
 */
export function validateSpec(rawSpec: unknown, options: { skipUserCreation?: boolean } = {}): ValidationResult {
  const hardErrors: ValidationError[] = [];
  const warnings: ValidationError[] = [];

  const spec = rawSpec as RawSpec | null | undefined;

  // ── Step 1: Validate entities ─────────────────────────────────────────────
  const { entities: rawEntities, errors: entityErrors } = validateEntities(
    spec?.entities
  );

  for (const e of entityErrors) {
    if (e.autoFixed) warnings.push(e);
    else hardErrors.push(e);
  }

  // If there are no entities at all (hard error), bail early — nothing else
  // makes sense without entities
  if (rawEntities.length === 0 && hardErrors.length > 0) {
    return { valid: false, errors: hardErrors };
  }

  // ── Step 2: Validate fields for each entity ───────────────────────────────
  const entitiesWithFields: PartialEntity[] = rawEntities.map(entity => {
    const rawEntity = (Array.isArray(spec?.entities) ? spec!.entities : [])
      .find((e: Record<string, unknown>) =>
        typeof e?.name === 'string' && e.name === entity.name
      ) ?? entity;

    const { fields, errors: fieldErrors } = validateFields(
      rawEntity as PartialEntity & { fields?: unknown }
    );

    for (const e of fieldErrors) {
      if (e.autoFixed) warnings.push(e);
      else hardErrors.push(e);
    }

    return { name: entity.name, fields };
  });

  // ── Step 3: Project name ──────────────────────────────────────────────────
  const { name: projectName, errors: nameErrors } = validateProjectName(
    spec?.projectName,
    entitiesWithFields
  );

  for (const e of nameErrors) {
    if (e.autoFixed) warnings.push(e);
    else hardErrors.push(e);
  }

  // ── Step 4: Add system fields + auto-create User entity ───────────────────
  const finalEntities = addSystemFields(entitiesWithFields, options.skipUserCreation);

  // ── Step 5: Validate relationships ────────────────────────────────────────
  const entityNames = finalEntities.map(e => e.name);
  const { rels, errors: relErrors } = validateRelationships(
    spec?.relationships,
    entityNames
  );

  for (const e of relErrors) {
    if (e.autoFixed) warnings.push(e);
    else hardErrors.push(e);
  }

  // ── Return ────────────────────────────────────────────────────────────────
  if (hardErrors.length > 0) {
    return { valid: false, errors: hardErrors };
  }

  return {
    valid: true,
    spec: {
      projectName,
      entities: finalEntities,
      relationships: rels
    },
    warnings
  };
}

export { ValidationResult, ValidationError } from './types';
export type { ValidatedSpec, ValidatedEntity, ValidatedField, ValidatedRelationship } from './types';
