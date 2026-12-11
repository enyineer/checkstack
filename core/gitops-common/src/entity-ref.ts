import { z } from "zod";

/**
 * K8s-style structured entity reference.
 * Used in YAML specs to reference other GitOps-managed entities.
 *
 * @example
 * ```yaml
 * healthchecks:
 *   - ref:
 *       kind: Healthcheck
 *       name: payment-db-check
 * ```
 */
export const entityRefSchema = z.object({
  kind: z.string().min(1),
  name: z.string().min(1),
});

export type EntityRef = z.infer<typeof entityRefSchema>;

/**
 * A reference that must point at ONE kind: `kind` is a literal, so a manifest
 * that writes `{ kind: Healthcheck, name: x }` where a System is expected is
 * rejected by the schema instead of resolving to an id of the wrong kind.
 * Use it for every reference field whose target kind is fixed.
 */
export function entityRefTo<K extends string>(kind: K) {
  return z.object({
    kind: z.literal(kind).describe(`Always ${kind}.`),
    name: z.string().min(1).describe(`metadata.name of the ${kind}.`),
  });
}

/**
 * Check if a value is a valid EntityRef shape (object with string `kind` and `name`).
 */
function isEntityRef(value: unknown): value is EntityRef {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.kind === "string" &&
    obj.kind.length > 0 &&
    typeof obj.name === "string" &&
    obj.name.length > 0
  );
}

/**
 * Recursively extract all entity refs from a spec value.
 *
 * Walks objects and arrays, collecting objects that have both
 * a `kind` (non-empty string) and `name` (non-empty string) property.
 * Matched refs are not recursed into (no double-counting).
 */
export function extractEntityRefs(value: unknown): EntityRef[] {
  const refs: EntityRef[] = [];
  walk(value, refs);
  return refs;
}

function walk(value: unknown, refs: EntityRef[]): void {
  if (typeof value !== "object" || value === null) {
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      walk(item, refs);
    }
    return;
  }

  // Check if this object IS a ref — collect it and stop recursing
  if (isEntityRef(value)) {
    refs.push({ kind: value.kind, name: value.name });
    return;
  }

  // Otherwise recurse into child values
  for (const child of Object.values(value as Record<string, unknown>)) {
    walk(child, refs);
  }
}

/** An entity ref together with where it sits in the document. */
export interface LocatedEntityRef extends EntityRef {
  /** Dotted path with array indexes, for example `spec.systemRef`. */
  path: string;
}

/**
 * Like {@link extractEntityRefs}, but also reports where each ref sits in the
 * value (`spec.healthchecks[0].ref`). Uses the same ref detection.
 */
export function extractEntityRefsWithPaths({
  value,
  basePath,
}: {
  value: unknown;
  basePath: string;
}): LocatedEntityRef[] {
  const refs: LocatedEntityRef[] = [];
  walkWithPaths({ value, path: basePath, refs });
  return refs;
}

function walkWithPaths({
  value,
  path,
  refs,
}: {
  value: unknown;
  path: string;
  refs: LocatedEntityRef[];
}): void {
  if (typeof value !== "object" || value === null) return;

  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      walkWithPaths({ value: item, path: `${path}[${index}]`, refs });
    }
    return;
  }

  if (isEntityRef(value)) {
    refs.push({ kind: value.kind, name: value.name, path });
    return;
  }

  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    walkWithPaths({
      value: child,
      path: path === "" ? key : `${path}.${key}`,
      refs,
    });
  }
}
