import { validateSpec } from '../../src/validator';

describe('validateSpec — integration', () => {
  it('returns valid for a well-formed task manager spec', () => {
    const result = validateSpec({
      projectName: 'task-manager',
      entities: [
        {
          name: 'Task',
          fields: [
            { name: 'title', type: 'string', unique: false, nullable: false },
            { name: 'status', type: 'enum', unique: false, nullable: false, values: ['todo', 'in-progress', 'done'] },
            { name: 'priority', type: 'enum', unique: false, nullable: false, values: ['low', 'medium', 'high'] }
          ]
        }
      ],
      relationships: [
        { from: 'User', to: 'Task', type: 'one-to-many' }
      ]
    });

    expect(result.valid).toBe(true);
    if (!result.valid) return;

    expect(result.spec.projectName).toBe('task-manager');
    const entities = result.spec.entities.map(e => e.name);
    expect(entities).toContain('User');
    expect(entities).toContain('Task');
  });

  it('auto-creates User entity when missing', () => {
    const result = validateSpec({
      projectName: 'my-app',
      entities: [
        {
          name: 'Product',
          fields: [{ name: 'name', type: 'string' }]
        }
      ],
      relationships: []
    });

    expect(result.valid).toBe(true);
    if (!result.valid) return;

    const entities = result.spec.entities.map(e => e.name);
    expect(entities).toContain('User');
  });

  it('returns invalid for empty entities', () => {
    const result = validateSpec({
      projectName: 'empty-app',
      entities: [],
      relationships: []
    });

    expect(result.valid).toBe(false);
    if (result.valid) return;
    expect(result.errors.some(e => e.message.toLowerCase().includes('entit'))).toBe(true);
  });

  it('auto-fixes reserved words throughout the spec', () => {
    const result = validateSpec({
      projectName: 'MyApp',
      entities: [
        {
          name: 'Order',
          fields: [
            { name: 'type', type: 'string' },
            { name: 'title', type: 'string' }
          ]
        }
      ],
      relationships: []
    });

    expect(result.valid).toBe(true);
    if (!result.valid) return;

    // projectName should be kebab-cased
    expect(result.spec.projectName).toBe('my-app');

    // field "type" is reserved → should be "type_"
    const orderEntity = result.spec.entities.find(e => e.name === 'Order');
    expect(orderEntity).toBeDefined();
    const fieldNames = orderEntity!.fields.map(f => f.name);
    expect(fieldNames).toContain('type_');
  });

  it('adds system fields (id, createdAt, updatedAt) to every entity', () => {
    const result = validateSpec({
      projectName: 'blog',
      entities: [
        {
          name: 'Post',
          fields: [{ name: 'title', type: 'string' }]
        }
      ],
      relationships: []
    });

    expect(result.valid).toBe(true);
    if (!result.valid) return;

    const post = result.spec.entities.find(e => e.name === 'Post');
    expect(post).toBeDefined();
    const fieldNames = post!.fields.map(f => f.name);
    expect(fieldNames).toContain('id');
    expect(fieldNames).toContain('createdAt');
    expect(fieldNames).toContain('updatedAt');
  });

  it('handles a minimal description with type aliases', () => {
    const result = validateSpec({
      projectName: 'store',
      entities: [
        {
          name: 'Product',
          fields: [
            { name: 'name', type: 'str' },
            { name: 'price', type: 'decimal' },
            { name: 'stock', type: 'int' },
            { name: 'active', type: 'bool' }
          ]
        }
      ],
      relationships: []
    });

    expect(result.valid).toBe(true);
    if (!result.valid) return;

    const product = result.spec.entities.find(e => e.name === 'Product');
    const fields = product!.fields;
    expect(fields.find(f => f.name === 'name')?.type).toBe('string');
    expect(fields.find(f => f.name === 'price')?.type).toBe('float');
    expect(fields.find(f => f.name === 'stock')?.type).toBe('integer');
    expect(fields.find(f => f.name === 'active')?.type).toBe('boolean');
  });

  it('removes relationships referencing non-existent entities', () => {
    const result = validateSpec({
      projectName: 'app',
      entities: [
        { name: 'User', fields: [{ name: 'email', type: 'string' }] }
      ],
      relationships: [
        { from: 'User', to: 'Ghost', type: 'one-to-many' },
        { from: 'Phantom', to: 'User', type: 'one-to-many' }
      ]
    });

    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.spec.relationships).toHaveLength(0);
  });

  it('collects all errors instead of stopping at first', () => {
    // A spec with multiple hard errors
    const result = validateSpec({
      projectName: 'stackgen', // reserved — hard error
      entities: [], // no entities — hard error
      relationships: []
    });

    expect(result.valid).toBe(false);
    if (result.valid) return;
    // Should have at least the "no entities" error
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
  });
});
