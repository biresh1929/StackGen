import { ValidatedEntity, ValidatedField } from '../types';

const SYSTEM_FIELDS: ValidatedField[] = [
  { name: 'id', type: 'uuid', unique: true, nullable: false },
  { name: 'createdAt', type: 'datetime', unique: false, nullable: false },
  { name: 'updatedAt', type: 'datetime', unique: false, nullable: false }
];

const SYSTEM_FIELD_NAMES = new Set(SYSTEM_FIELDS.map(f => f.name.toLowerCase()));

const DEFAULT_USER_FIELDS: ValidatedField[] = [
  { name: 'email', type: 'string', unique: true, nullable: false },
  { name: 'passwordHash', type: 'string', unique: false, nullable: false }
];

/**
 * Add system fields (id, createdAt, updatedAt) to every entity.
 * Auto-create User entity if none exists (unless skipUserCreation is set).
 * System fields are prepended and don't count toward the 20-field limit.
 */
export function addSystemFields(entities: ValidatedEntity[], skipUserCreation = false): ValidatedEntity[] {
  let result = entities.map(entity => {
    // Remove any user-defined system fields to avoid duplicates
    const customFields = entity.fields.filter(
      f => !SYSTEM_FIELD_NAMES.has(f.name.toLowerCase())
    );

    return {
      ...entity,
      fields: [...SYSTEM_FIELDS, ...customFields]
    };
  });

  // Auto-create User entity if missing; if it exists but has no email/passwordHash, add them
  const userIndex = result.findIndex(e => e.name.toLowerCase() === 'user');
  if (userIndex === -1) {
    if (!skipUserCreation) {
      const userEntity: ValidatedEntity = {
        name: 'User',
        fields: [...SYSTEM_FIELDS, ...DEFAULT_USER_FIELDS]
      };
      result = [userEntity, ...result];
    }
  } else {
    const user = result[userIndex];
    const fieldNames = new Set(user.fields.map(f => f.name.toLowerCase()));
    const missingUserFields = DEFAULT_USER_FIELDS.filter(
      f => !fieldNames.has(f.name.toLowerCase())
    );
    if (missingUserFields.length > 0) {
      result[userIndex] = {
        ...user,
        fields: [...user.fields, ...missingUserFields]
      };
    }
  }

  return result;
}
