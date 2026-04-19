import { validateRelationships } from '../../src/validator/checks/relationships';

const entities = ['User', 'Task', 'Project', 'Tag'];

describe('validateRelationships', () => {
  it('returns empty array for non-array input', () => {
    const { rels } = validateRelationships(null, entities);
    expect(rels).toHaveLength(0);
  });

  it('removes relationship where "from" entity does not exist', () => {
    const { rels, errors } = validateRelationships(
      [{ from: 'Ghost', to: 'Task', type: 'one-to-many' }],
      entities
    );
    expect(rels).toHaveLength(0);
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('removes relationship where "to" entity does not exist', () => {
    const { rels, errors } = validateRelationships(
      [{ from: 'User', to: 'Ghost', type: 'one-to-many' }],
      entities
    );
    expect(rels).toHaveLength(0);
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('removes self-referential relationships', () => {
    const { rels, errors } = validateRelationships(
      [{ from: 'User', to: 'User', type: 'one-to-many' }],
      entities
    );
    expect(rels).toHaveLength(0);
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('maps "has many" alias to one-to-many', () => {
    const { rels } = validateRelationships(
      [{ from: 'User', to: 'Task', type: 'has many' }],
      entities
    );
    expect(rels[0].type).toBe('one-to-many');
  });

  it('maps "belongs to" alias to one-to-many', () => {
    const { rels } = validateRelationships(
      [{ from: 'Task', to: 'User', type: 'belongs to' }],
      entities
    );
    expect(rels[0].type).toBe('one-to-many');
  });

  it('maps "has one" alias to one-to-one', () => {
    const { rels } = validateRelationships(
      [{ from: 'User', to: 'Task', type: 'has one' }],
      entities
    );
    expect(rels[0].type).toBe('one-to-one');
  });

  it('defaults unknown relationship type to one-to-many', () => {
    const { rels, errors } = validateRelationships(
      [{ from: 'User', to: 'Task', type: 'weird-type' }],
      entities
    );
    expect(rels[0].type).toBe('one-to-many');
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('auto-generates through for many-to-many without junction table', () => {
    const { rels, errors } = validateRelationships(
      [{ from: 'User', to: 'Project', type: 'many-to-many' }],
      entities
    );
    expect(rels[0].through).toBe('UserProject');
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('keeps existing through for many-to-many', () => {
    const { rels } = validateRelationships(
      [{ from: 'User', to: 'Project', type: 'many-to-many', through: 'UserProjects' }],
      entities
    );
    expect(rels[0].through).toBe('UserProjects');
  });

  it('deduplicates same from+to+type', () => {
    const { rels, errors } = validateRelationships(
      [
        { from: 'User', to: 'Task', type: 'one-to-many' },
        { from: 'User', to: 'Task', type: 'one-to-many' }
      ],
      entities
    );
    expect(rels).toHaveLength(1);
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('caps at 10 relationships', () => {
    const manyRels = Array.from({ length: 12 }, (_, i) => ({
      from: 'User',
      to: i % 2 === 0 ? 'Task' : 'Project',
      type: 'one-to-many',
      // vary by adding a note to avoid deduplication
      _extra: i
    }));
    // Use unique from/to pairs to avoid dedup
    const uniqueEntities = ['E0','E1','E2','E3','E4','E5','E6','E7','E8','E9','E10','E11'];
    const uniqueRels = Array.from({ length: 12 }, (_, i) => ({
      from: uniqueEntities[i],
      to: uniqueEntities[(i + 1) % 12],
      type: 'one-to-many'
    }));
    const { rels, errors } = validateRelationships(uniqueRels, uniqueEntities);
    expect(rels.length).toBeLessThanOrEqual(10);
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('detects and breaks a circular FK chain A→B→C→A', () => {
    const circularEntities = ['A', 'B', 'C'];
    const { rels, errors } = validateRelationships(
      [
        { from: 'A', to: 'B', type: 'one-to-many' },
        { from: 'B', to: 'C', type: 'one-to-many' },
        { from: 'C', to: 'A', type: 'one-to-many' }
      ],
      circularEntities
    );
    // At least one relationship should be converted to many-to-many
    expect(rels.some(r => r.type === 'many-to-many')).toBe(true);
    expect(errors.some(e => e.autoFixed && e.message.includes('Circular'))).toBe(true);
  });

  it('does not modify non-circular relationships', () => {
    const { rels, errors } = validateRelationships(
      [
        { from: 'User', to: 'Task', type: 'one-to-many' },
        { from: 'Task', to: 'Project', type: 'one-to-many' }
      ],
      entities
    );
    expect(rels.every(r => r.type === 'one-to-many')).toBe(true);
    expect(errors.filter(e => !e.autoFixed)).toHaveLength(0);
  });
});
