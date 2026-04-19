import { validateEntities } from '../../src/validator/checks/entities';

describe('validateEntities', () => {
  it('returns hard error for empty array', () => {
    const { entities, errors } = validateEntities([]);
    expect(entities).toHaveLength(0);
    expect(errors.some(e => !e.autoFixed)).toBe(true);
  });

  it('returns hard error for non-array input', () => {
    const { entities, errors } = validateEntities(null);
    expect(entities).toHaveLength(0);
    expect(errors.some(e => !e.autoFixed)).toBe(true);
  });

  it('returns hard error for undefined', () => {
    const { entities, errors } = validateEntities(undefined);
    expect(entities).toHaveLength(0);
    expect(errors.some(e => !e.autoFixed)).toBe(true);
  });

  it('accepts valid entities', () => {
    const { entities, errors } = validateEntities([
      { name: 'User', fields: [] },
      { name: 'Task', fields: [] }
    ]);
    expect(entities).toHaveLength(2);
    expect(errors.filter(e => !e.autoFixed)).toHaveLength(0);
  });

  it('caps at 8 entities', () => {
    const input = Array.from({ length: 10 }, (_, i) => ({ name: `Entity${i}`, fields: [] }));
    const { entities, errors } = validateEntities(input);
    expect(entities).toHaveLength(8);
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('converts snake_case to PascalCase', () => {
    const { entities } = validateEntities([{ name: 'user_profile', fields: [] }]);
    expect(entities[0].name).toBe('UserProfile');
  });

  it('converts lowercase to PascalCase', () => {
    const { entities } = validateEntities([{ name: 'task', fields: [] }]);
    expect(entities[0].name).toBe('Task');
  });

  it('deduplicates case-insensitively — keeps first', () => {
    const { entities, errors } = validateEntities([
      { name: 'User', fields: [] },
      { name: 'user', fields: [] },
      { name: 'USER', fields: [] }
    ]);
    expect(entities).toHaveLength(1);
    expect(entities[0].name).toBe('User');
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('renames "class" to "class_"', () => {
    const { entities, errors } = validateEntities([{ name: 'class', fields: [] }]);
    expect(entities[0].name).toBe('Class_');
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('handles entity with no name gracefully', () => {
    const { entities } = validateEntities([{ fields: [] }]);
    // Should not crash, may produce an empty-name entity that gets fixed
    expect(Array.isArray(entities)).toBe(true);
  });

  it('filters out non-object entries', () => {
    const { entities } = validateEntities([
      { name: 'Task', fields: [] },
      null,
      'string',
      42
    ]);
    expect(entities).toHaveLength(1);
  });
});
