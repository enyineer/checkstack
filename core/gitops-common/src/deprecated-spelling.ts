/**
 * The old manifest spelling, read in one explicit step BEFORE schema
 * validation, so kinds and extensions only ever see the current form.
 *
 * Old form: `apiVersion: checkstack.io/...` on a document or in a reference, or
 * a reference without `apiVersion`. It is deprecated: an object that already
 * existed keeps syncing with a warning, a new one is rejected.
 */
import type { EntityEnvelope } from "./entity-envelope";
import {
  CHECKSTACK_API_VERSION,
  isDeprecatedApiVersion,
} from "./namespace";

/** One place of a document that is written the old way. */
export interface DeprecatedSpelling {
  /** For example `apiVersion` or `spec.healthchecks[0].ref`. */
  path: string;
  /** What to write instead. */
  fix: string;
}

/** Starts every stored warning about an old spelling. */
export const DEPRECATION_WARNING_PREFIX = "Deprecated spelling, ";

export const formatDeprecationWarning = ({ path, fix }: DeprecatedSpelling): string =>
  `${DEPRECATION_WARNING_PREFIX}${path}: ${fix}`;

export const isDeprecationWarning = (warning: string): boolean =>
  warning.startsWith(DEPRECATION_WARNING_PREFIX);

const insteadOf = (written: string) =>
  `write ${CHECKSTACK_API_VERSION} instead of ${written}`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function upgradeValue({
  value,
  path,
  isCheckstackKind,
  found,
}: {
  value: unknown;
  path: string;
  isCheckstackKind: (kind: string) => boolean;
  found: DeprecatedSpelling[];
}): unknown {
  if (Array.isArray(value)) {
    return value.map((item, index) =>
      upgradeValue({ value: item, path: `${path}[${index}]`, isCheckstackKind, found }),
    );
  }
  if (!isRecord(value)) return value;

  const { apiVersion, kind, name } = value;
  if (typeof kind === "string" && typeof name === "string" && kind !== "" && name !== "") {
    if (apiVersion === undefined) {
      // Without an apiVersion only a reference to one of Checkstack's own kinds
      // ever worked; any other object with a `kind` and a `name` is data.
      if (isCheckstackKind(kind)) {
        found.push({ path, fix: `add apiVersion: ${CHECKSTACK_API_VERSION}` });
        return { apiVersion: CHECKSTACK_API_VERSION, ...value };
      }
    } else if (typeof apiVersion === "string" && isDeprecatedApiVersion(apiVersion)) {
      found.push({ path: `${path}.apiVersion`, fix: insteadOf(apiVersion) });
      return { ...value, apiVersion: CHECKSTACK_API_VERSION };
    }
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      upgradeValue({ value: child, path: `${path}.${key}`, isCheckstackKind, found }),
    ]),
  );
}

/**
 * Turn a parsed document into the current form and report every place that was
 * written the old way. A document in the current form comes back unchanged.
 */
export function upgradeDeprecatedSpelling({
  entity,
  isCheckstackKind,
}: {
  entity: EntityEnvelope;
  /** Whether Checkstack's namespace has a kind of this name. */
  isCheckstackKind: (kind: string) => boolean;
}): { entity: EntityEnvelope; deprecations: DeprecatedSpelling[] } {
  const deprecations: DeprecatedSpelling[] = [];
  let apiVersion = entity.apiVersion;
  if (isDeprecatedApiVersion(apiVersion)) {
    deprecations.push({ path: "apiVersion", fix: insteadOf(apiVersion) });
    apiVersion = CHECKSTACK_API_VERSION;
  }
  if (entity.spec === undefined) {
    return { entity: { ...entity, apiVersion }, deprecations };
  }
  const spec = Object.fromEntries(
    Object.entries(entity.spec).map(([key, child]) => [
      key,
      upgradeValue({ value: child, path: `spec.${key}`, isCheckstackKind, found: deprecations }),
    ]),
  );
  return { entity: { ...entity, apiVersion, spec }, deprecations };
}

/**
 * Whether an object may still be written the old way: only one that already
 * existed when Checkstack was upgraded, and has not been moved to the current
 * form since. The stored fact is on its provenance row, or on its detached
 * object once the row is gone. A sync and the manifest validator both ask here.
 *
 * A row that tracks an object decides alone. A row without one (a failed first
 * sync, a conflict) does not hide the flag of the object it is about to take up
 * again.
 */
export function allowsDeprecatedSpelling({
  row,
  detached,
}: {
  /** The object's provenance row, when it has one. */
  row: { deprecatedSpellingAllowed: boolean; tracksObject: boolean } | undefined;
  /** The object GitOps stopped tracking under this identity, if any. */
  detached: { deprecatedSpellingAllowed: boolean } | undefined;
}): boolean {
  if (row?.deprecatedSpellingAllowed) return true;
  if (row?.tracksObject) return false;
  return detached?.deprecatedSpellingAllowed ?? false;
}
