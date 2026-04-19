export const PYTHON_RESERVED = new Set([
  'false', 'none', 'true', 'and', 'as', 'assert', 'async', 'await',
  'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except',
  'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is',
  'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try',
  'while', 'with', 'yield'
]);

export const SQLALCHEMY_RESERVED = new Set([
  // SQLAlchemy model attribute names that conflict
  'metadata', 'query', 'id', 'type', 'table', 'column', 'index',
  'registry', 'columns', 'primary_key', 'foreign_keys', 'relationships',
  'mapper', 'session', 'get', 'filter', 'order_by', 'group_by'
]);

export const SQL_RESERVED = new Set([
  'select', 'insert', 'update', 'delete', 'drop', 'create', 'alter',
  'table', 'index', 'view', 'trigger', 'procedure', 'function',
  'from', 'where', 'join', 'inner', 'outer', 'left', 'right', 'full',
  'on', 'as', 'group', 'order', 'having', 'limit', 'offset',
  'union', 'intersect', 'except', 'distinct', 'all', 'any', 'exists',
  'in', 'is', 'not', 'and', 'or', 'null', 'true', 'false',
  'primary', 'foreign', 'key', 'constraint', 'unique', 'default',
  'check', 'references', 'cascade', 'set', 'value', 'values',
  'column', 'row', 'user', 'schema', 'database', 'between', 'like',
  'case', 'when', 'then', 'else', 'end', 'with', 'by', 'into',
  'commit', 'rollback', 'transaction', 'begin', 'grant', 'revoke'
]);

// Combined set for field name checks
export const ALL_FIELD_RESERVED = new Set([
  ...PYTHON_RESERVED,
  ...SQLALCHEMY_RESERVED,
  ...SQL_RESERVED
]);

// Entity names that conflict with Python/SQLAlchemy
export const ENTITY_RESERVED = new Set([
  ...PYTHON_RESERVED,
  ...SQLALCHEMY_RESERVED
]);

// Project names reserved by StackGen itself
export const PROJECT_RESERVED = new Set([
  'stackgen', 'docker', 'postgres', 'redis'
]);
