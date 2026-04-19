import { ValidationError, PartialEntity } from '../types';
import { toKebabCase, truncateAtWordBoundary } from '../utils';
import { PROJECT_RESERVED } from '../reservedWords';

const MAX_LENGTH = 30;

export function validateProjectName(
  raw: unknown,
  entities: PartialEntity[]
): { name: string; errors: ValidationError[] } {
  const errors: ValidationError[] = [];

  // 1. Must exist and be a non-empty string
  let name: string;
  if (!raw || typeof raw !== 'string' || raw.trim() === '') {
    // Auto-fix: derive from first entity name
    if (entities.length > 0) {
      const derived = toKebabCase(entities[0].name);
      name = derived || 'my-project';
      errors.push({
        field: 'projectName',
        message: `Project name was missing — derived "${name}" from your first entity.`,
        autoFixed: true,
        fixDescription: `Set to "${name}"`
      });
    } else {
      name = 'my-project';
      errors.push({
        field: 'projectName',
        message: 'Project name was missing and no entities found to derive one from.',
        autoFixed: true,
        fixDescription: 'Set to "my-project"'
      });
    }
  } else {
    name = raw.trim();
  }

  // 2. Must be kebab-case
  const kebab = toKebabCase(name);
  if (kebab !== name) {
    errors.push({
      field: 'projectName',
      message: `Project name "${name}" was converted to kebab-case.`,
      autoFixed: true,
      fixDescription: `Renamed to "${kebab}"`
    });
    name = kebab;
  }

  // 3. Max 30 characters
  if (name.length > MAX_LENGTH) {
    const truncated = truncateAtWordBoundary(name, MAX_LENGTH);
    errors.push({
      field: 'projectName',
      message: `Project name was too long (${name.length} chars) — truncated to "${truncated}".`,
      autoFixed: true,
      fixDescription: `Truncated to "${truncated}"`
    });
    name = truncated;
  }

  // 4. Must not be a reserved name (hard error)
  if (PROJECT_RESERVED.has(name.toLowerCase())) {
    errors.push({
      field: 'projectName',
      message: `"${name}" is a reserved name (stackgen, docker, postgres, redis, nginx, app, api). Please choose a different project name.`,
      autoFixed: false
    });
  }

  return { name, errors };
}
