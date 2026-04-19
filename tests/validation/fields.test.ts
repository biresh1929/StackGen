import { validateFields } from '../../src/validator/checks/fields';
import { PartialEntity } from '../../src/validator/types';

function makeEntity(name: string, fields: object[]): PartialEntity & { fields: object[] } {
  return { name, fields } as PartialEntity & { fields: object[] };
}

describe('validateFields', () => {
  it('converts decimal type alias to float', () => {
    const { fields } = validateFields(makeEntity('Invoice', [
      { name: 'amount', type: 'decimal' }
    ]));
    expect(fields.find(f => f.name === 'amount')?.type).toBe('float');
  });

  it('converts double type alias to float', () => {
    const { fields } = validateFields(makeEntity('Item', [
      { name: 'price', type: 'double' }
    ]));
    expect(fields.find(f => f.name === 'price')?.type).toBe('float');
  });

  it('converts str to string', () => {
    const { fields } = validateFields(makeEntity('User', [
      { name: 'firstName', type: 'str' }
    ]));
    expect(fields.find(f => f.name === 'firstName')?.type).toBe('string');
  });

  it('converts int to integer', () => {
    const { fields } = validateFields(makeEntity('Task', [
      { name: 'count', type: 'int' }
    ]));
    expect(fields.find(f => f.name === 'count')?.type).toBe('integer');
  });

  it('converts number to integer', () => {
    const { fields } = validateFields(makeEntity('Task', [
      { name: 'score', type: 'number' }
    ]));
    expect(fields.find(f => f.name === 'score')?.type).toBe('integer');
  });

  it('converts bool to boolean', () => {
    const { fields } = validateFields(makeEntity('Task', [
      { name: 'isActive', type: 'bool' }
    ]));
    expect(fields.find(f => f.name === 'isActive')?.type).toBe('boolean');
  });

  it('converts date to datetime', () => {
    const { fields } = validateFields(makeEntity('Task', [
      { name: 'dueDate', type: 'date' }
    ]));
    expect(fields.find(f => f.name === 'dueDate')?.type).toBe('datetime');
  });

  it('converts json to text', () => {
    const { fields } = validateFields(makeEntity('Config', [
      { name: 'settings', type: 'json' }
    ]));
    expect(fields.find(f => f.name === 'settings')?.type).toBe('text');
  });

  it('renames "order" field to "order_"', () => {
    const { fields, errors } = validateFields(makeEntity('Task', [
      { name: 'order', type: 'integer' }
    ]));
    expect(fields.some(f => f.name === 'order_')).toBe(true);
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('renames "class" field to "class_"', () => {
    const { fields } = validateFields(makeEntity('Course', [
      { name: 'class', type: 'string' }
    ]));
    expect(fields.some(f => f.name === 'class_')).toBe(true);
  });

  it('converts PascalCase field name to camelCase', () => {
    const { fields } = validateFields(makeEntity('User', [
      { name: 'FirstName', type: 'string' }
    ]));
    expect(fields.some(f => f.name === 'firstName')).toBe(true);
  });

  it('converts snake_case field name to camelCase', () => {
    const { fields } = validateFields(makeEntity('User', [
      { name: 'first_name', type: 'string' }
    ]));
    expect(fields.some(f => f.name === 'firstName')).toBe(true);
  });

  it('deduplicates fields case-insensitively', () => {
    const { fields, errors } = validateFields(makeEntity('User', [
      { name: 'email', type: 'string' },
      { name: 'Email', type: 'string' },
      { name: 'EMAIL', type: 'string' }
    ]));
    const emailFields = fields.filter(f => f.name.toLowerCase() === 'email');
    expect(emailFields).toHaveLength(1);
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('caps at 20 fields', () => {
    const tooManyFields = Array.from({ length: 25 }, (_, i) => ({
      name: `field${i}`,
      type: 'string'
    }));
    const { fields, errors } = validateFields(makeEntity('BigEntity', tooManyFields));
    expect(fields.length).toBeLessThanOrEqual(20);
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('returns hard error for enum with 0 values', () => {
    const { errors } = validateFields(makeEntity('Task', [
      { name: 'status', type: 'enum', values: [] }
    ]));
    expect(errors.some(e => !e.autoFixed)).toBe(true);
  });

  it('converts enum with 1 value to string type', () => {
    const { fields, errors } = validateFields(makeEntity('Task', [
      { name: 'status', type: 'enum', values: ['active'] }
    ]));
    const f = fields.find(f => f.name === 'status');
    expect(f?.type).toBe('string');
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('keeps valid enum with 2+ values', () => {
    const { fields } = validateFields(makeEntity('Task', [
      { name: 'status', type: 'enum', values: ['todo', 'done'] }
    ]));
    const f = fields.find(f => f.name === 'status');
    expect(f?.type).toBe('enum');
    expect(f?.values).toEqual(['todo', 'done']);
  });

  it('defaults unknown type to string', () => {
    const { fields, errors } = validateFields(makeEntity('Task', [
      { name: 'data', type: 'xml' }
    ]));
    expect(fields.find(f => f.name === 'data')?.type).toBe('string');
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('allows entity with no custom fields (thin/role entities are valid)', () => {
    const { errors, fields } = validateFields(makeEntity('Empty', []));
    // No hard errors — empty entities are valid (system fields + FK is a real pattern)
    expect(errors.some(e => !e.autoFixed)).toBe(false);
    expect(fields).toHaveLength(0);
  });

  it('strips system fields from custom fields list', () => {
    const { fields } = validateFields(makeEntity('Task', [
      { name: 'id', type: 'uuid' },
      { name: 'createdAt', type: 'datetime' },
      { name: 'title', type: 'string' }
    ]));
    // id and createdAt should not be in the returned fields
    // (they'll be added back by systemFields.ts)
    expect(fields.some(f => f.name === 'id')).toBe(false);
    expect(fields.some(f => f.name === 'title')).toBe(true);
  });
});
