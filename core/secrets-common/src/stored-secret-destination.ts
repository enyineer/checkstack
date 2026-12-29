import { z } from "zod";
import {
  getConfigMeta,
  isDestinationSchema,
  isSecretClearSentinel,
  isSecretSchema,
  isStoredSecretMarker,
  schemaAlternatives,
} from "@checkstack/common";
import { normalizeSecretEnvValue } from "./env-mapping";
import { collectSecretNames } from "./secret-field";
import {
  holdsSecretUseRule,
  type SecretReferencePrincipal,
} from "./secret-reference-authz";
import { secretUseHint } from "./secret-use-denial";

/**
 * The one rule "a stored secret never follows a changed destination".
 *
 * Every editor round-trips a redacted config, so a secret the platform holds (a
 * blank field, an opaque marker, a `${{ secrets.NAME }}` reference) is used
 * again without the caller ever seeing its value. If the same write or test
 * also decides WHERE that value goes, the caller could learn it. This module
 * compares what is stored with what comes in and reports each secret that would
 * reach somewhere new; the owning plugin refuses, or lets a caller through who
 * may use secrets.
 *
 * Pure and domain-agnostic, so health checks, automations, connections,
 * telemetry sources and settings pages share it instead of writing their own.
 */

/** Key under which consumers declare a secret -> env mapping. */
const SECRET_ENV_KEY = "secretEnv";

/** Stands in for a stored value the caller cannot read (see {@link withStoredSecrets}). */
const STORED_VALUE_PLACEHOLDER = "\u0000stored";

/** One config object: what is stored, what comes in, and the schema of both. */
export interface StoredSecretScope {
  /** Prefix of the reported field paths, e.g. `config` or `collectors[e1]`. */
  path: string;
  schema: z.ZodTypeAny;
  /**
   * The SAVED value, in the shape of `schema` (migrate it first). Undefined for
   * something new, and when the saved one was of another type: everything in
   * `incoming` then counts as new.
   *
   * Its secret fields hold what a read hands out (a marker, a reference, or the
   * stand-in of {@link withStoredSecrets}), never a decrypted value: typing the
   * same password again for a new address is exactly what is asked for.
   */
  stored: unknown;
  incoming: unknown;
}

/** Why a stored secret would reach somewhere new. */
export interface StoredSecretRedirect {
  /**
   * - `destination`: an `x-destination` field changed and a stored secret is kept.
   * - `moved`: a reference or marker sits in a field that did not hold it before.
   * - `code`: text that can use a mapped secret (a script, a step) changed.
   */
  kind: "destination" | "moved" | "code";
  /** Paths of the fields holding the stored secrets. */
  secretFields: string[];
  /** Paths of the changed fields. Empty for `moved`. */
  changedFields: string[];
}

interface ScopeScan {
  changedDestinations: string[];
  /** Changed text outside destinations and secrets: a script, a header, a step. */
  changedText: string[];
  keptSecrets: string[];
  movedSecrets: string[];
  keptEnvSecrets: string[];
  movedEnvSecrets: string[];
}

/** The schema's `.default()` value, if any wrapper declares one. */
function defaultValueOf(schema: z.ZodTypeAny): unknown {
  let current = schema;
  for (;;) {
    if (current instanceof z.ZodDefault) return current.def.defaultValue;
    if (current instanceof z.ZodOptional || current instanceof z.ZodNullable) {
      current = current.unwrap() as z.ZodTypeAny;
      continue;
    }
    return undefined;
  }
}

const isBlank = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  (typeof value === "string" && value.trim() === "");

/**
 * Blank / absent falls back to the schema default, so an explicit default
 * equals an omitted field. Everything else compares RAW: a template only counts
 * as changed when its text changes.
 */
function comparable(schema: z.ZodTypeAny, value: unknown): unknown {
  if (!isBlank(value)) return value;
  const fallback = defaultValueOf(schema);
  return isBlank(fallback) ? undefined : fallback;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object") return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

const asArray = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];

/** Values that cannot carry a secret anywhere: a number, a switch, a fixed choice. */
const isInertLeaf = (schema: z.ZodTypeAny): boolean =>
  schema instanceof z.ZodNumber ||
  schema instanceof z.ZodBoolean ||
  schema instanceof z.ZodBigInt ||
  schema instanceof z.ZodDate ||
  schema instanceof z.ZodEnum ||
  schema instanceof z.ZodLiteral ||
  schema instanceof z.ZodNull ||
  schema instanceof z.ZodUndefined;

const isSecretEnvSchema = (schema: z.ZodTypeAny): boolean =>
  getConfigMeta(schema)?.["x-secret-env"] === true;

const isAnnotated = (schema: z.ZodTypeAny): boolean =>
  isSecretSchema(schema) ||
  isDestinationSchema(schema) ||
  isSecretEnvSchema(schema);

const secretNamesOf = (mapped: unknown): string[] =>
  typeof mapped === "string"
    ? collectSecretNames({ value: normalizeSecretEnvValue(mapped) })
    : [];

/** Walk ONE scope, pairing incoming with stored values under its schema. */
function scanScope({
  scope,
  isStoredHandle,
}: {
  scope: StoredSecretScope;
  isStoredHandle: (value: string) => boolean;
}): ScopeScan {
  const scan: ScopeScan = {
    changedDestinations: [],
    changedText: [],
    keptSecrets: [],
    movedSecrets: [],
    keptEnvSecrets: [],
    movedEnvSecrets: [],
  };

  const visitSecret = (
    incoming: unknown,
    stored: unknown,
    path: string,
  ): void => {
    if (isSecretClearSentinel(incoming)) return;
    if (isBlank(incoming)) {
      if (!isBlank(stored)) scan.keptSecrets.push(path);
      return;
    }
    if (incoming === stored) {
      scan.keptSecrets.push(path);
      return;
    }
    // A reference or a marker names a value the platform holds. Copying it into
    // another field is not the same as typing the value again.
    if (
      typeof incoming === "string" &&
      (isStoredHandle(incoming) ||
        collectSecretNames({ value: incoming }).length > 0)
    ) {
      scan.movedSecrets.push(path);
    }
  };

  /** Renaming a variable is harmless, so names compare across the whole mapping. */
  const visitSecretEnv = (
    incoming: unknown,
    stored: unknown,
    path: string,
  ): void => {
    const before = new Set(
      Object.values(asRecord(stored)).flatMap((mapped) => secretNamesOf(mapped)),
    );
    for (const [key, mapped] of Object.entries(asRecord(incoming))) {
      const names = secretNamesOf(mapped);
      if (names.length === 0) continue;
      const kept = names.every((name) => before.has(name));
      (kept ? scan.keptEnvSecrets : scan.movedEnvSecrets).push(`${path}.${key}`);
    }
  };

  const walk = (
    schema: z.ZodTypeAny,
    incoming: unknown,
    stored: unknown,
    path: string,
  ): void => {
    if (isSecretSchema(schema)) {
      visitSecret(incoming, stored, path);
      return;
    }
    if (isSecretEnvSchema(schema)) {
      visitSecretEnv(incoming, stored, path);
      return;
    }
    if (isDestinationSchema(schema)) {
      if (!sameValue(comparable(schema, stored), comparable(schema, incoming))) {
        scan.changedDestinations.push(path);
      }
      return;
    }
    // Nothing on either side: also what ends the walk of a recursive schema.
    if (incoming === undefined && stored === undefined) return;

    // Conservative: every union branch and both sides of a pipe are scanned
    // (fields are keyed by name, so one shared by branches is found once per
    // branch; the result is deduplicated).
    for (const alternative of schemaAlternatives(schema)) {
      if (alternative !== schema && isAnnotated(alternative)) {
        walk(alternative, incoming, stored, path);
      } else if (alternative instanceof z.ZodObject) {
        const before = asRecord(stored);
        const after = asRecord(incoming);
        const shape = alternative.shape as Record<string, z.ZodTypeAny>;
        for (const [key, child] of Object.entries(shape)) {
          const childPath = `${path}.${key}`;
          if (key === SECRET_ENV_KEY) {
            visitSecretEnv(after[key], before[key], childPath);
          } else {
            walk(child, after[key], before[key], childPath);
          }
        }
        const catchall = alternative.def.catchall as z.ZodTypeAny | undefined;
        if (!catchall) continue;
        for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
          if (key in shape) continue;
          walk(catchall, after[key], before[key], `${path}.${key}`);
        }
      } else if (
        alternative instanceof z.ZodRecord ||
        alternative instanceof z.ZodMap
      ) {
        const before = asRecord(stored);
        const after = asRecord(incoming);
        for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
          walk(
            alternative.def.valueType as z.ZodTypeAny,
            after[key],
            before[key],
            `${path}.${key}`,
          );
        }
      } else if (
        alternative instanceof z.ZodArray ||
        alternative instanceof z.ZodTuple
      ) {
        const before = asArray(stored);
        const after = asArray(incoming);
        for (let index = 0; index < Math.max(before.length, after.length); index++) {
          const element =
            alternative instanceof z.ZodArray
              ? alternative.element
              : (alternative.def.items[index] ?? alternative.def.rest);
          if (!element) continue;
          walk(
            element as z.ZodTypeAny,
            after[index],
            before[index],
            `${path}[${index}]`,
          );
        }
      } else if (
        !isInertLeaf(alternative) &&
        !sameValue(comparable(schema, stored), comparable(schema, incoming))
      ) {
        scan.changedText.push(path);
      }
    }
  };

  walk(scope.schema, scope.incoming, scope.stored, scope.path);
  return scan;
}

const unique = (paths: string[]): string[] => [...new Set(paths)];

/**
 * PURE: the stored secrets this write or test would send somewhere new.
 *
 * Pass every scope whose secrets and destinations can meet in ONE call (a
 * strategy and its collectors); pass scopes that never share a secret (two
 * automation steps) in separate calls. An empty result means nothing to refuse.
 *
 * `isStoredHandle` recognizes the caller's own marker prefix for a secret kept
 * server-side; the markers forms already know are always recognized.
 */
export function findStoredSecretRedirects({
  scopes,
  isStoredHandle = () => false,
}: {
  scopes: readonly StoredSecretScope[];
  isStoredHandle?: (value: string) => boolean;
}): StoredSecretRedirect[] {
  const scans = scopes.map((scope) =>
    scanScope({
      scope,
      isStoredHandle: (value) =>
        isStoredSecretMarker(value) || isStoredHandle(value),
    }),
  );
  const redirects: StoredSecretRedirect[] = [];

  const destinations = unique(scans.flatMap((scan) => scan.changedDestinations));
  const kept = unique(
    scans.flatMap((scan) => [...scan.keptSecrets, ...scan.keptEnvSecrets]),
  );
  if (destinations.length > 0 && kept.length > 0) {
    redirects.push({
      kind: "destination",
      secretFields: kept,
      changedFields: destinations,
    });
  }

  const moved = unique(
    scans.flatMap((scan) => [...scan.movedSecrets, ...scan.movedEnvSecrets]),
  );
  if (moved.length > 0) {
    redirects.push({ kind: "moved", secretFields: moved, changedFields: [] });
  }

  // A mapped secret is only visible to its own scope, so only that scope's text
  // (script body, step, header) can carry it out.
  for (const scan of scans) {
    if (scan.keptEnvSecrets.length === 0 || scan.changedText.length === 0) {
      continue;
    }
    redirects.push({
      kind: "code",
      secretFields: unique(scan.keptEnvSecrets),
      changedFields: unique(scan.changedText),
    });
  }
  return redirects;
}

/**
 * A stored config read WITHOUT its secret values, made comparable: each named
 * field that holds a stored value gets a stand-in, so leaving it blank counts
 * as keeping it.
 */
export function withStoredSecrets({
  values,
  storedSecretFields,
}: {
  values: Record<string, unknown>;
  storedSecretFields: readonly string[];
}): Record<string, unknown> {
  return {
    ...values,
    ...Object.fromEntries(
      storedSecretFields.map((key) => [key, STORED_VALUE_PLACEHOLDER]),
    ),
  };
}

/** `collectors[e1].url` -> `url`: the name people see in the form. */
const leafName = (path: string): string =>
  path.slice(path.lastIndexOf(".") + 1);

const names = (paths: string[]): string =>
  unique(paths.map((path) => leafName(path))).join(", ");

/** What to do about the redirects, without saying who may do more. */
export function formatStoredSecretRedirects({
  redirects,
}: {
  redirects: readonly StoredSecretRedirect[];
}): string {
  return redirects
    .map(({ kind, secretFields, changedFields }) => {
      switch (kind) {
        case "destination": {
          return `Re-enter ${names(secretFields)} when changing ${names(changedFields)}. A stored secret is not sent to a new address without it.`;
        }
        case "moved": {
          return `Enter the value of ${names(secretFields)} again. A stored secret is not used in a new place without it.`;
        }
        case "code": {
          return `You are not allowed to change ${names(changedFields)} here, because it can read a stored secret (${names(secretFields)}).`;
        }
      }
    })
    .join(" ");
}

export type StoredSecretAuthorization =
  | { allowed: true }
  | {
      allowed: false;
      secretFields: string[];
      destinationFields: string[];
      message: string;
    };

/**
 * PURE decision: may this caller save or test `scopes`? Allowed when no stored
 * secret reaches somewhere new, for a trusted service (GitOps apply, S2S), for
 * a holder of the GLOBAL manage rule of the resource (`holdsGlobalManage`,
 * decided by the owning plugin) and for a holder of
 * `secrets.secret-reference.operate` (or `*`).
 */
export function authorizeStoredSecretUse({
  principal,
  holdsGlobalManage,
  scopes,
  isStoredHandle,
}: {
  principal: SecretReferencePrincipal | undefined;
  holdsGlobalManage: boolean;
  scopes: readonly StoredSecretScope[];
  isStoredHandle?: (value: string) => boolean;
}): StoredSecretAuthorization {
  const redirects = findStoredSecretRedirects({ scopes, isStoredHandle });
  if (redirects.length === 0) return { allowed: true };
  if (principal?.type === "service") return { allowed: true };
  if (principal && holdsGlobalManage) return { allowed: true };
  if (holdsSecretUseRule(principal)) return { allowed: true };
  return {
    allowed: false,
    secretFields: unique(redirects.flatMap((redirect) => redirect.secretFields)),
    destinationFields: unique(
      redirects.flatMap((redirect) => redirect.changedFields),
    ),
    message: `${formatStoredSecretRedirects({ redirects })} ${secretUseHint({
      orElse: "or to make the change for you",
    })}`,
  };
}

// ─── Per-scope walk of the first two consumers ─────────────────────────────

/** Both sides of the "kept secret + changed destination" rule. */
export interface DestinationSecretConflicts {
  /** Paths of destination fields whose raw value changed. */
  changedDestinations: string[];
  /** Paths of fields whose stored secret is used again by this update. */
  keptSecrets: string[];
}

/**
 * PURE: append ONE scope's changed destinations and reused secrets to `result`.
 * It sees neither scripts nor a secret moved at an unchanged address: use
 * {@link authorizeStoredSecretUse} / {@link findStoredSecretRedirects} in new
 * code.
 */
export function scanDestinationSecretScope({
  schema,
  incoming,
  stored,
  prefix,
  result,
  isStoredHandle = () => false,
}: {
  schema: z.ZodTypeAny;
  incoming: unknown;
  stored: unknown;
  prefix: string;
  result: DestinationSecretConflicts;
  isStoredHandle?: (value: string) => boolean;
}): void {
  const scan = scanScope({
    scope: { path: prefix, schema, stored, incoming },
    isStoredHandle,
  });
  result.changedDestinations.push(...scan.changedDestinations);
  result.keptSecrets.push(
    ...scan.keptSecrets,
    ...scan.movedSecrets,
    ...scan.keptEnvSecrets,
    ...scan.movedEnvSecrets,
  );
}

/** Dedupe both path lists (union branches can report a field twice). */
export function dedupeDestinationSecretConflicts(
  conflicts: DestinationSecretConflicts,
): DestinationSecretConflicts {
  return {
    changedDestinations: unique(conflicts.changedDestinations),
    keptSecrets: unique(conflicts.keptSecrets),
  };
}
