/**
 * Finds fields in a manifest value that its JSON Schema does not know. A sync
 * silently drops such fields (a typo like `intervalSecond` is simply ignored),
 * so the validator surfaces them as warnings, with a "did you mean".
 */

type JsonSchema = Record<string, unknown>;

export interface UnknownField {
  /** Dotted path with array indexes, rooted at the walked value. */
  path: string;
  /** The unknown key. */
  key: string;
  /** Closest known key, when one is near. */
  suggestion?: string;
  /** All known keys at that level. */
  known: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Levenshtein distance, for "did you mean". */
function distance({ a, b }: { a: string; b: string }): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        previous + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      previous = current;
    }
  }
  return row[b.length];
}

/** The closest of `candidates` to `word`, when it is plausibly a typo of it. */
export function closestMatch({
  word,
  candidates,
}: {
  word: string;
  candidates: readonly string[];
}): string | undefined {
  let best: { candidate: string; score: number } | undefined;
  for (const candidate of candidates) {
    const score = distance({
      a: word.toLowerCase(),
      b: candidate.toLowerCase(),
    });
    if (best === undefined || score < best.score) best = { candidate, score };
  }
  if (best === undefined) return undefined;
  const limit = Math.max(2, Math.floor(Math.max(word.length, best.candidate.length) / 3));
  return best.score <= limit ? best.candidate : undefined;
}

/** Resolve a local `$ref` (`#` or `#/$defs/x`) against the root schema. */
function resolveRef({
  schema,
  root,
}: {
  schema: JsonSchema;
  root: JsonSchema;
}): JsonSchema {
  let current = schema;
  for (let depth = 0; depth < 20; depth++) {
    const ref = current.$ref;
    if (typeof ref !== "string") return current;
    if (ref === "#") {
      current = root;
      continue;
    }
    const match = /^#\/(\$defs|definitions)\/(.+)$/.exec(ref);
    const defs = match ? root[match[1]] : undefined;
    const target = match && isRecord(defs) ? defs[match[2]] : undefined;
    if (!isRecord(target)) return current;
    current = target;
  }
  return current;
}

/** The object-typed branches of a schema (itself, or the branches of an anyOf/oneOf). */
function objectBranches({
  schema,
  root,
}: {
  schema: JsonSchema;
  root: JsonSchema;
}): JsonSchema[] {
  const resolved = resolveRef({ schema, root });
  const union = resolved.anyOf ?? resolved.oneOf;
  if (Array.isArray(union)) {
    return union
      .filter((branch): branch is JsonSchema => isRecord(branch))
      .flatMap((branch) => objectBranches({ schema: branch, root }));
  }
  return resolved.type === "object" || isRecord(resolved.properties)
    ? [resolved]
    : [];
}

/** The array item schema of a schema, looking through unions. */
function itemSchemas({
  schema,
  root,
}: {
  schema: JsonSchema;
  root: JsonSchema;
}): JsonSchema[] {
  const resolved = resolveRef({ schema, root });
  const union = resolved.anyOf ?? resolved.oneOf;
  if (Array.isArray(union)) {
    return union
      .filter((branch): branch is JsonSchema => isRecord(branch))
      .flatMap((branch) => itemSchemas({ schema: branch, root }));
  }
  return resolved.type === "array" && isRecord(resolved.items)
    ? [resolved.items]
    : [];
}

function walk({
  schema,
  root,
  value,
  path,
  found,
  depth,
}: {
  schema: JsonSchema;
  root: JsonSchema;
  value: unknown;
  path: string;
  found: UnknownField[];
  depth: number;
}): void {
  if (depth > 12) return;

  if (Array.isArray(value)) {
    const items = itemSchemas({ schema, root });
    // Only follow when exactly one item schema applies, to stay unambiguous.
    if (items.length !== 1) return;
    for (const [index, item] of value.entries()) {
      walk({
        schema: items[0],
        root,
        value: item,
        path: `${path}[${index}]`,
        found,
        depth: depth + 1,
      });
    }
    return;
  }

  if (!isRecord(value)) return;

  const branches = objectBranches({ schema, root });
  // Several object shapes (a union of objects): which one applies is unknown.
  if (branches.length !== 1) return;
  const branch = branches[0];
  const properties = isRecord(branch.properties) ? branch.properties : {};
  const known = Object.keys(properties);

  for (const [key, child] of Object.entries(value)) {
    const childSchema = properties[key];
    const childPath = path === "" ? key : `${path}.${key}`;
    if (childSchema === undefined) {
      // Only flag when the schema is closed. An open object (a record, or
      // `additionalProperties` set to anything but false) accepts any key.
      if (branch.additionalProperties === false && known.length > 0) {
        found.push({
          path: childPath,
          key,
          suggestion: closestMatch({ word: key, candidates: known }),
          known,
        });
      }
      continue;
    }
    if (isRecord(childSchema)) {
      walk({
        schema: childSchema,
        root,
        value: child,
        path: childPath,
        found,
        depth: depth + 1,
      });
    }
  }
}

/**
 * Walk `value` along `schema` and report every key the schema does not
 * declare. Ambiguous spots (a union of several object shapes) are skipped, so
 * a reported field really is unknown.
 */
export function findUnknownFields({
  schema,
  value,
  basePath,
}: {
  schema: JsonSchema;
  value: unknown;
  basePath: string;
}): UnknownField[] {
  const found: UnknownField[] = [];
  walk({ schema, root: schema, value, path: basePath, found, depth: 0 });
  return found;
}
