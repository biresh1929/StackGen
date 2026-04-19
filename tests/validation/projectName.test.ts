import { validateProjectName } from '../../src/validator/checks/projectName';

const entities = [{ name: 'Task', fields: [] }];

describe('validateProjectName', () => {
  it('derives name from first entity when missing', () => {
    const { name, errors } = validateProjectName(undefined, entities);
    expect(name).toBe('task');
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('derives name from first entity when empty string', () => {
    const { name, errors } = validateProjectName('', entities);
    expect(name).toBe('task');
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('falls back to my-project when missing and no entities', () => {
    const { name } = validateProjectName(undefined, []);
    expect(name).toBe('my-project');
  });

  it('converts PascalCase to kebab-case', () => {
    const { name, errors } = validateProjectName('MyTaskManager', []);
    expect(name).toBe('my-task-manager');
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('converts spaces to kebab-case', () => {
    const { name } = validateProjectName('my task manager', []);
    expect(name).toBe('my-task-manager');
  });

  it('strips special characters', () => {
    const { name } = validateProjectName('my_task@manager!', []);
    expect(name).toBe('my-task-manager');
  });

  it('passes valid kebab-case unchanged', () => {
    const { name, errors } = validateProjectName('task-manager', []);
    expect(name).toBe('task-manager');
    expect(errors.filter(e => !e.autoFixed)).toHaveLength(0);
  });

  it('truncates at word boundary when longer than 30 chars', () => {
    const { name, errors } = validateProjectName('my-very-long-project-name-that-exceeds-limit', []);
    expect(name.length).toBeLessThanOrEqual(30);
    expect(errors.some(e => e.autoFixed)).toBe(true);
  });

  it('does not truncate at 30 chars exactly', () => {
    const input = 'a'.repeat(30);
    const { name } = validateProjectName(input, []);
    expect(name).toBe(input);
  });

  it('returns hard error for reserved name stackgen', () => {
    const { errors } = validateProjectName('stackgen', []);
    expect(errors.some(e => !e.autoFixed)).toBe(true);
  });

  it('returns hard error for reserved name docker', () => {
    const { errors } = validateProjectName('docker', []);
    expect(errors.some(e => !e.autoFixed)).toBe(true);
  });

  it('returns hard error for reserved name postgres', () => {
    const { errors } = validateProjectName('postgres', []);
    expect(errors.some(e => !e.autoFixed)).toBe(true);
  });

  it('returns hard error for reserved name redis', () => {
    const { errors } = validateProjectName('redis', []);
    expect(errors.some(e => !e.autoFixed)).toBe(true);
  });

  it('auto-fixes but also flags reserved name after conversion', () => {
    // e.g. "Docker" converts to "docker" which is reserved
    const { errors } = validateProjectName('Docker', []);
    expect(errors.some(e => !e.autoFixed)).toBe(true);
  });
});
