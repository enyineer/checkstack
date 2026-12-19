import { z } from "zod";

/**
 * Backstage entity references and the Checkstack system ids they link to.
 *
 * A Backstage entity ref is `<kind>:<namespace>/<name>` (for example
 * `component:default/payments-api`). Checkstack stores the link against its own
 * system id, and the import provider derives a source-agnostic provenance
 * identity from the ref (`backstage:<namespace>/<kind>/<name>`) so a Backstage
 * ref can never collide with a Git-hosted manifest.
 */

/** One segment of a ref (kind, namespace or name). */
const REF_SEGMENT = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

/** Whether a string is a valid Backstage ref segment. */
export function isBackstageRefSegment({ value }: { value: string }): boolean {
  return REF_SEGMENT.test(value);
}

/** A parsed Backstage entity reference. */
export interface BackstageEntityRef {
  /** Entity kind, e.g. `component` or `system`. */
  kind: string;
  /** Entity namespace, usually `default`. */
  namespace: string;
  /** Entity name. */
  name: string;
}

/** The `backstage:` prefix of a provenance source ref. */
export const BACKSTAGE_SOURCE_REF_PREFIX = "backstage:";

/** Maximum length of a Backstage entity ref (matches the host boundary). */
export const BACKSTAGE_ENTITY_REF_MAX_LENGTH = 256;

/**
 * Parse a Backstage entity ref (`<kind>:<namespace>/<name>`). Returns
 * `undefined` for anything malformed rather than throwing, so it is safe on
 * untrusted catalog input.
 */
export function parseBackstageEntityRef({
  ref,
}: {
  ref: string;
}): BackstageEntityRef | undefined {
  const colon = ref.indexOf(":");
  if (colon <= 0) return undefined;
  const kind = ref.slice(0, colon);
  const rest = ref.slice(colon + 1);
  const slash = rest.indexOf("/");
  if (slash <= 0) return undefined;
  const namespace = rest.slice(0, slash);
  const name = rest.slice(slash + 1);
  if (
    !isBackstageRefSegment({ value: kind }) ||
    !isBackstageRefSegment({ value: namespace }) ||
    !isBackstageRefSegment({ value: name })
  ) {
    return undefined;
  }
  return { kind, namespace, name };
}

/** Format a parsed ref back to its canonical string. */
export function formatBackstageEntityRef({ ref }: { ref: BackstageEntityRef }): string {
  return `${ref.kind}:${ref.namespace}/${ref.name}`;
}

/** A validated Backstage entity ref string. */
export const backstageEntityRefSchema = z
  .string()
  .min(1)
  .max(BACKSTAGE_ENTITY_REF_MAX_LENGTH)
  .refine((ref) => parseBackstageEntityRef({ ref }) !== undefined, {
    message: "Expected a Backstage entity ref `kind:namespace/name`.",
  });

/** A Checkstack system id (a platform resource id). */
export const checkstackSystemIdSchema = z.string().min(1).max(128);

/**
 * Derive the source-agnostic provenance identity for a Backstage ref:
 * `backstage:<namespace>/<kind>/<name>`. It is unique per entity and never
 * collides with a Git provider's `(kind, entityName)` provenance.
 */
export function backstageSourceRef({ ref }: { ref: BackstageEntityRef }): string {
  return `${BACKSTAGE_SOURCE_REF_PREFIX}${ref.namespace}/${ref.kind}/${ref.name}`;
}

/** Parse a provenance source ref back to its entity ref. */
export function parseBackstageSourceRef({
  sourceRef,
}: {
  sourceRef: string;
}): BackstageEntityRef | undefined {
  if (!sourceRef.startsWith(BACKSTAGE_SOURCE_REF_PREFIX)) return undefined;
  const rest = sourceRef.slice(BACKSTAGE_SOURCE_REF_PREFIX.length);
  const parts = rest.split("/");
  if (parts.length !== 3) return undefined;
  const [namespace, kind, name] = parts as [string, string, string];
  if (
    !isBackstageRefSegment({ value: kind }) ||
    !isBackstageRefSegment({ value: namespace }) ||
    !isBackstageRefSegment({ value: name })
  ) {
    return undefined;
  }
  return { kind, namespace, name };
}
