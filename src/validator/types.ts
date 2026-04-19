export type FieldType =
  | 'string'
  | 'integer'
  | 'boolean'
  | 'float'
  | 'datetime'
  | 'enum'
  | 'uuid'
  | 'text';

export type RelationshipType =
  | 'one-to-one'
  | 'one-to-many'
  | 'many-to-many';

// Loose types from Groq — anything goes
export interface RawField {
  name?: unknown;
  type?: unknown;
  unique?: unknown;
  nullable?: unknown;
  values?: unknown;
}

export interface RawEntity {
  name?: unknown;
  fields?: unknown;
}

export interface RawRelationship {
  from?: unknown;
  to?: unknown;
  type?: unknown;
  through?: unknown;
}

export interface RawSpec {
  projectName?: unknown;
  entities?: unknown;
  relationships?: unknown;
}

// Clean types after validation
export interface ValidatedField {
  name: string;
  type: FieldType;
  unique: boolean;
  nullable: boolean;
  values?: string[]; // only for enum
}

export interface ValidatedEntity {
  name: string;
  fields: ValidatedField[];
}

export interface ValidatedRelationship {
  from: string;
  to: string;
  type: RelationshipType;
  through?: string;
}

export interface ValidatedSpec {
  projectName: string;
  entities: ValidatedEntity[];
  relationships: ValidatedRelationship[];
}

export interface ValidationError {
  field: string;
  message: string;
  autoFixed: boolean;
  fixDescription?: string;
}

export type ValidationResult =
  | { valid: true; spec: ValidatedSpec; warnings: ValidationError[] }
  | { valid: false; errors: ValidationError[] };

// Intermediate type used while building up validated entities
export interface PartialEntity {
  name: string;
  fields: ValidatedField[];
}
