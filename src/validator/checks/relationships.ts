import { ValidationError, ValidatedRelationship, RelationshipType } from '../types';

const MAX_RELATIONSHIPS = 10;

const TYPE_ALIASES: Record<string, RelationshipType> = {
  'has one': 'one-to-one',
  'has-one': 'one-to-one',
  'one to one': 'one-to-one',
  'has many': 'one-to-many',
  'has-many': 'one-to-many',
  'one to many': 'one-to-many',
  'belongs to': 'one-to-many',
  'belongs-to': 'one-to-many',
  'belongs to many': 'many-to-many',
  'belongs-to-many': 'many-to-many',
  'has and belongs to many': 'many-to-many',
  'many to many': 'many-to-many'
};

const VALID_TYPES = new Set<RelationshipType>([
  'one-to-one',
  'one-to-many',
  'many-to-many'
]);

export function validateRelationships(
  raw: unknown,
  entityNames: string[]
): { rels: ValidatedRelationship[]; errors: ValidationError[] } {
  const errors: ValidationError[] = [];

  // Build a map from lowercase name (with or without trailing _) → actual entity name
  // This lets "Class" resolve to "Class_" when entity was renamed due to reserved word
  const entityLookup = new Map<string, string>();
  for (const name of entityNames) {
    entityLookup.set(name.toLowerCase(), name);
    const stripped = name.toLowerCase().replace(/_+$/, '');
    if (!entityLookup.has(stripped)) entityLookup.set(stripped, name);
  }

  if (!Array.isArray(raw)) {
    return { rels: [], errors };
  }

  let rels: ValidatedRelationship[] = [];

  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const rel = r as Record<string, unknown>;

    let from = typeof rel.from === 'string' ? rel.from : '';
    let to = typeof rel.to === 'string' ? rel.to : '';
    const rawType = typeof rel.type === 'string' ? rel.type.toLowerCase() : '';
    const through = typeof rel.through === 'string' ? rel.through : undefined;

    // Resolve entity names — handles reserved-word renames (e.g. Class → Class_)
    const resolvedFrom = entityLookup.get(from.toLowerCase());
    const resolvedTo = entityLookup.get(to.toLowerCase());

    if (!resolvedFrom || !resolvedTo) {
      const missing = [!resolvedFrom && from, !resolvedTo && to].filter(Boolean).join(', ');
      errors.push({
        field: `relationships.${from}-${to}`,
        message: `Relationship between "${from}" and "${to}" references unknown entity: ${missing}. Removed.`,
        autoFixed: true,
        fixDescription: `Removed relationship`
      });
      continue;
    }

    from = resolvedFrom;
    to = resolvedTo;

    // No self-referential
    if (from.toLowerCase() === to.toLowerCase()) {
      errors.push({
        field: `relationships.${from}-${to}`,
        message: `Self-referential relationship on "${from}" removed.`,
        autoFixed: true,
        fixDescription: `Removed self-referential relationship`
      });
      continue;
    }

    // Normalize type
    let type: RelationshipType;
    if (VALID_TYPES.has(rawType as RelationshipType)) {
      type = rawType as RelationshipType;
    } else if (TYPE_ALIASES[rawType]) {
      type = TYPE_ALIASES[rawType];
      errors.push({
        field: `relationships.${from}-${to}`,
        message: `Relationship type "${rel.type}" mapped to "${type}".`,
        autoFixed: true,
        fixDescription: `Type set to "${type}"`
      });
    } else {
      type = 'one-to-many';
      errors.push({
        field: `relationships.${from}-${to}`,
        message: `Unknown relationship type "${rel.type}" — defaulted to "one-to-many".`,
        autoFixed: true,
        fixDescription: `Type set to "one-to-many"`
      });
    }

    // many-to-many must have "through"
    let throughVal = through;
    if (type === 'many-to-many' && !throughVal) {
      throughVal = `${from}${to}`;
      errors.push({
        field: `relationships.${from}-${to}`,
        message: `many-to-many between "${from}" and "${to}" had no junction table — generated "${throughVal}".`,
        autoFixed: true,
        fixDescription: `Set through to "${throughVal}"`
      });
    }

    rels.push({ from, to, type, ...(throughVal ? { through: throughVal } : {}) });
  }

  // Deduplicate (same from + to + type)
  const relSeen = new Set<string>();
  rels = rels.filter(r => {
    const key = `${r.from.toLowerCase()}-${r.to.toLowerCase()}-${r.type}`;
    if (relSeen.has(key)) {
      errors.push({
        field: `relationships.${r.from}-${r.to}`,
        message: `Duplicate relationship between "${r.from}" and "${r.to}" (${r.type}) removed.`,
        autoFixed: true,
        fixDescription: `Removed duplicate`
      });
      return false;
    }
    relSeen.add(key);
    return true;
  });

  // Detect and break circular FK chains (one-to-many only)
  rels = breakCircularChains(rels, errors);

  // Cap at MAX_RELATIONSHIPS
  if (rels.length > MAX_RELATIONSHIPS) {
    const dropped = rels.slice(MAX_RELATIONSHIPS)
      .map(r => `${r.from}→${r.to}`).join(', ');
    errors.push({
      field: 'relationships',
      message: `More than ${MAX_RELATIONSHIPS} relationships — kept first ${MAX_RELATIONSHIPS}. Dropped: ${dropped}.`,
      autoFixed: true,
      fixDescription: `Kept first ${MAX_RELATIONSHIPS}`
    });
    rels = rels.slice(0, MAX_RELATIONSHIPS);
  }

  return { rels, errors };
}

/**
 * Detect cycles in one-to-many relationships using DFS.
 * When a cycle is found, the last edge in the cycle is converted to many-to-many.
 */
function breakCircularChains(
  rels: ValidatedRelationship[],
  errors: ValidationError[]
): ValidatedRelationship[] {
  const result = [...rels];

  // Build adjacency list for one-to-many (A has-many B means B has FK to A)
  // We track A → B for cycle detection
  const getEdges = () => {
    const adj = new Map<string, string[]>();
    for (const r of result) {
      if (r.type === 'one-to-many') {
        const key = r.from.toLowerCase();
        if (!adj.has(key)) adj.set(key, []);
        adj.get(key)!.push(r.to.toLowerCase());
      }
    }
    return adj;
  };

  const findCycle = (adj: Map<string, string[]>): string[] | null => {
    const visited = new Set<string>();
    const stack = new Set<string>();
    const path: string[] = [];

    const dfs = (node: string): boolean => {
      visited.add(node);
      stack.add(node);
      path.push(node);

      const neighbors = adj.get(node) ?? [];
      for (const neighbor of neighbors) {
        if (!visited.has(neighbor)) {
          if (dfs(neighbor)) return true;
        } else if (stack.has(neighbor)) {
          // Found cycle — return the cycle path
          const cycleStart = path.indexOf(neighbor);
          return true;
        }
      }

      stack.delete(node);
      path.pop();
      return false;
    };

    for (const node of adj.keys()) {
      if (!visited.has(node)) {
        path.length = 0;
        if (dfs(node)) {
          return [...path];
        }
      }
    }
    return null;
  };

  // Iterate up to N times to break all cycles
  for (let i = 0; i < 10; i++) {
    const adj = getEdges();
    const cycle = findCycle(adj);
    if (!cycle) break;

    // Find the last one-to-many relationship in the cycle path and convert it
    const cycleNodes = cycle;
    let broken = false;

    for (let j = cycleNodes.length - 1; j >= 0; j--) {
      const from = cycleNodes[j];
      const to = cycleNodes[(j + 1) % cycleNodes.length];
      const idx = result.findIndex(
        r => r.type === 'one-to-many' &&
          r.from.toLowerCase() === from &&
          r.to.toLowerCase() === to
      );
      if (idx !== -1) {
        const rel = result[idx];
        const through = `${rel.from}${rel.to}`;
        result[idx] = { ...rel, type: 'many-to-many', through };
        errors.push({
          field: `relationships.${rel.from}-${rel.to}`,
          message: `Circular FK chain detected. Converted "${rel.from}"→"${rel.to}" to many-to-many with junction table "${through}".`,
          autoFixed: true,
          fixDescription: `Changed to many-to-many`
        });
        broken = true;
        break;
      }
    }

    if (!broken) break; // safety — shouldn't happen
  }

  return result;
}
