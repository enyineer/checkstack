import { z } from "zod";
import { CHECKSTACK_API_VERSION, normalizeApiVersion } from "./namespace";

/**
 * K8s-style structured entity reference.
 * Used in YAML specs to reference other GitOps-managed entities. `apiVersion`
 * names the namespace of the target's kind, so it is always written.
 *
 * @example
 * ```yaml
 * healthchecks:
 *   - ref:
 *       apiVersion: checkstack.dev/v1
 *       kind: Healthcheck
 *       name: payment-db-check
 * ```
 */
export const entityRefSchema = z.object({
  apiVersion: z.string().min(1),
  kind: z.string().min(1),
  name: z.string().min(1),
});

export type EntityRef = z.infer<typeof entityRefSchema>;

/**
 * A reference that must point at ONE kind: `apiVersion` and `kind` are
 * literals, so a manifest that writes `{ kind: Healthcheck, name: x }` where a
 * System is expected is rejected by the schema instead of resolving to an id of
 * the wrong kind. Use it for every reference field whose target kind is fixed.
 * The old spelling is turned into this form before validation
 * (`upgradeDeprecatedSpelling`).
 */
export function entityRefTo<K extends string>(target: {
  /** The apiVersion of the target kind; Checkstack's own when left out. */
  apiVersion?: string;
  kind: K;
}) {
  const apiVersion = normalizeApiVersion(target.apiVersion ?? CHECKSTACK_API_VERSION);
  return z.object({
    apiVersion: z.literal(apiVersion).describe(`Always ${apiVersion}.`),
    kind: z.literal(target.kind).describe(`Always ${target.kind}.`),
    name: z.string().min(1).describe(`metadata.name of the ${target.kind}.`),
  });
}

/**
 * Check if a value is a valid EntityRef shape (object with string `apiVersion`, `kind` and `name`).
 */
function isEntityRef(value: unknown): value is EntityRef {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.apiVersion === "string" &&
    obj.apiVersion.length > 0 &&
    typeof obj.kind === "string" &&
    obj.kind.length > 0 &&
    typeof obj.name === "string" &&
    obj.name.length > 0
  );
}

/**
 * Recursively extract all entity refs from a spec value.
 *
 * Walks objects and arrays, collecting objects that have an `apiVersion`, a
 * `kind` and a `name` (non-empty strings).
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
    refs.push({ apiVersion: normalizeApiVersion(value.apiVersion), kind: value.kind, name: value.name });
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
    refs.push({ apiVersion: normalizeApiVersion(value.apiVersion), kind: value.kind, name: value.name, path });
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
