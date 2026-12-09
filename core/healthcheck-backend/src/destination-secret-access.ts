import { z } from "zod";
import { ORPCError } from "@orpc/server";
import {
  isDestinationSchema,
  isSecretSchema,
  type AuthUser,
} from "@checkstack/backend-api";
import { isSecretClearSentinel } from "@checkstack/common";
import type { CollectorConfigEntry } from "@checkstack/healthcheck-common";
import {
  holdsSecretUseRule,
  SECRET_USE_ACCESS_RULE_ID,
} from "@checkstack/secrets-common";
import type { GetCollectorSchema } from "./config-secrets";
import { hasGlobalConfigurationManage } from "./secret-reference-access";

/**
 * Write-time guard against redirecting a STORED credential.
 *
 * The configuration editor round-trips a redacted config, so a blank/absent
 * `x-secret` field means "keep the stored value" (`mergeSecretFields`). Without
 * this guard a team-scoped manager could change WHERE a check connects (an
 * `x-destination` field: host, URL, base URL, port, proxy URL) while keeping a
 * password/token they never saw, and the platform would send that credential
 * to the new destination.
 *
 * Rule: when any destination field changes AND any stored secret is kept, the
 * caller must be a service, hold the global configuration manage rule, or hold
 * `secrets.secret-reference.operate` (or `*`). Otherwise the update is FORBIDDEN until
 * the secret is re-entered (or cleared). The check spans the WHOLE
 * configuration (strategy config + every collector), because a secret in one
 * scope (e.g. the HTTP strategy's bearer token) is sent to a destination in
 * another (the HTTP request collector's URL).
 *
 * Handler-enforced (no instanceAccess mode can express it); pinned by
 * `destination-secret-access.test.ts` and surfaced via `accessNote` on
 * `updateConfiguration`.
 */

export interface DestinationSecretConflicts {
  /** Paths of destination fields whose raw value changed. */
  changedDestinations: string[];
  /** Paths of secret fields whose stored value is kept by this update. */
  keptSecrets: string[];
}

function unwrap(schema: z.ZodTypeAny): z.ZodTypeAny {
  let current = schema;
  for (;;) {
    if (current instanceof z.ZodOptional || current instanceof z.ZodNullable) {
      current = current.unwrap() as z.ZodTypeAny;
      continue;
    }
    if (current instanceof z.ZodDefault) {
      current = current.def.innerType as z.ZodTypeAny;
      continue;
    }
    return current;
  }
}

/** The schema's `.default()` value, if any wrapper declares one. */
function defaultValueOf(schema: z.ZodTypeAny): unknown {
  let current = schema;
  for (;;) {
    if (current instanceof z.ZodDefault) {
      return current.def.defaultValue;
    }
    if (current instanceof z.ZodOptional || current instanceof z.ZodNullable) {
      current = current.unwrap() as z.ZodTypeAny;
      continue;
    }
    return undefined;
  }
}

/**
 * Normalize a destination value for comparison: blank/absent falls back to
 * the schema default (so an explicit default equals an omitted field), and an
 * empty string equals absent. Template strings compare RAW - a template only
 * counts as changed when its text changes.
 */
function normalizeDestination(schema: z.ZodTypeAny, value: unknown): unknown {
  const isBlank =
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "");
  if (!isBlank) return value;
  const fallback = defaultValueOf(schema);
  if (
    fallback === undefined ||
    (typeof fallback === "string" && fallback.trim() === "")
  ) {
    return undefined;
  }
  return fallback;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object") return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * Walk ONE scope (strategy config or a collector config) pairing the incoming
 * value with the stored value under the scope's schema.
 */
function scanScope({
  schema,
  incoming,
  stored,
  prefix,
  result,
}: {
  schema: z.ZodTypeAny;
  incoming: unknown;
  stored: unknown;
  prefix: string;
  result: DestinationSecretConflicts;
}): void {
  const walk = (
    nodeSchema: z.ZodTypeAny,
    incomingValue: unknown,
    storedValue: unknown,
    path: string,
  ): void => {
    if (isSecretSchema(nodeSchema)) {
      const storedIsSet =
        typeof storedValue === "string" && storedValue.trim() !== "";
      if (!storedIsSet) return;
      if (isSecretClearSentinel(incomingValue)) return;
      const incomingIsSet =
        typeof incomingValue === "string" && incomingValue.trim() !== "";
      // Blank/absent = "keep existing" (mergeSecretFields); a value identical
      // to the stored one (e.g. a `${{ secrets.* }}` reference round-tripped
      // by the redacted read) is kept too. A newly typed value is not.
      if (!incomingIsSet || incomingValue === storedValue) {
        result.keptSecrets.push(path);
      }
      return;
    }

    if (isDestinationSchema(nodeSchema)) {
      const before = normalizeDestination(nodeSchema, storedValue);
      const after = normalizeDestination(nodeSchema, incomingValue);
      if (!sameValue(before, after)) result.changedDestinations.push(path);
      return;
    }

    const unwrapped = unwrap(nodeSchema);

    if (unwrapped instanceof z.ZodObject) {
      const incomingRecord = asRecord(incomingValue);
      const storedRecord = asRecord(storedValue);
      if (!incomingRecord && !storedRecord) return;
      const shape = unwrapped.shape as Record<string, z.ZodTypeAny>;
      for (const [key, fieldSchema] of Object.entries(shape)) {
        walk(
          fieldSchema,
          incomingRecord?.[key],
          storedRecord?.[key],
          `${path}.${key}`,
        );
      }
      return;
    }

    if (unwrapped instanceof z.ZodArray) {
      const incomingArray = Array.isArray(incomingValue) ? incomingValue : [];
      const storedArray = Array.isArray(storedValue) ? storedValue : [];
      const element = unwrapped.element as z.ZodTypeAny;
      const length = Math.max(incomingArray.length, storedArray.length);
      for (let index = 0; index < length; index++) {
        walk(
          element,
          incomingArray[index],
          storedArray[index],
          `${path}[${index}]`,
        );
      }
      return;
    }

    if (
      unwrapped instanceof z.ZodDiscriminatedUnion ||
      unwrapped instanceof z.ZodUnion
    ) {
      // Conservative: scan every branch (fields are keyed by name, so a field
      // shared across branches is found once per branch; deduped below).
      for (const option of unwrapped.options as z.ZodTypeAny[]) {
        walk(option, incomingValue, storedValue, path);
      }
    }
  };

  walk(schema, incoming, stored, prefix);
}

const dedupe = (paths: string[]): string[] => [...new Set(paths)];

/**
 * PURE: which destination fields change and which stored secrets are kept by
 * this update. `incomingConfig` / `incomingCollectors` undefined means "not
 * part of this (partial) update" - the stored value stays, so its secrets are
 * kept and its destinations unchanged. Unregistered strategy/collector scopes
 * are skipped: the service preserves their stored config verbatim.
 */
export function findDestinationSecretConflicts({
  strategySchema,
  storedConfig,
  incomingConfig,
  storedCollectors,
  incomingCollectors,
  getCollectorSchema,
}: {
  strategySchema: z.ZodTypeAny | undefined;
  storedConfig: Record<string, unknown> | undefined;
  incomingConfig: Record<string, unknown> | undefined;
  storedCollectors: CollectorConfigEntry[] | undefined;
  incomingCollectors: CollectorConfigEntry[] | undefined;
  getCollectorSchema: GetCollectorSchema;
}): DestinationSecretConflicts {
  const result: DestinationSecretConflicts = {
    changedDestinations: [],
    keptSecrets: [],
  };

  if (strategySchema) {
    scanScope({
      schema: strategySchema,
      incoming: incomingConfig ?? storedConfig,
      stored: storedConfig,
      prefix: "config",
      result,
    });
  }

  const storedById = new Map(
    (storedCollectors ?? []).map((entry) => [entry.id, entry]),
  );
  for (const entry of incomingCollectors ?? storedCollectors ?? []) {
    const schema = getCollectorSchema(entry.collectorId);
    if (!schema) continue;
    scanScope({
      schema,
      incoming: entry.config,
      stored: storedById.get(entry.id)?.config,
      prefix: `collectors[${entry.id}]`,
      result,
    });
  }

  return {
    changedDestinations: dedupe(result.changedDestinations),
    keptSecrets: dedupe(result.keptSecrets),
  };
}

export type DestinationSecretAuthorization =
  | { allowed: true }
  | {
      allowed: false;
      secretFields: string[];
      destinationFields: string[];
      message: string;
    };

/** The trailing field name of a path (`collectors[e1].url` -> `url`). */
const leafName = (path: string): string => path.slice(path.lastIndexOf(".") + 1);

/** Human-readable FORBIDDEN message. Leads with the action (toasts truncate). */
export function formatDestinationSecretDenial({
  secretFields,
  destinationFields,
}: {
  secretFields: string[];
  destinationFields: string[];
}): string {
  const secrets = dedupe(secretFields.map((path) => leafName(path))).join(", ");
  const destinations = dedupe(destinationFields.map((path) => leafName(path))).join(", ");
  return (
    `Re-enter ${secrets} when changing ${destinations}. A stored secret is ` +
    `only kept across a destination change for callers with the global ` +
    `manage permission for health checks or the "${SECRET_USE_ACCESS_RULE_ID}" ` +
    `permission.`
  );
}

export interface DestinationSecretAccessInput {
  user: AuthUser | undefined;
  strategySchema: z.ZodTypeAny | undefined;
  storedConfig: Record<string, unknown> | undefined;
  incomingConfig: Record<string, unknown> | undefined;
  storedCollectors: CollectorConfigEntry[] | undefined;
  incomingCollectors: CollectorConfigEntry[] | undefined;
  getCollectorSchema: GetCollectorSchema;
}

/** PURE decision for a configuration update. */
export function resolveDestinationSecretAccess({
  user,
  ...scopes
}: DestinationSecretAccessInput): DestinationSecretAuthorization {
  const { changedDestinations, keptSecrets } =
    findDestinationSecretConflicts(scopes);
  if (changedDestinations.length === 0 || keptSecrets.length === 0) {
    return { allowed: true };
  }
  // hasGlobalConfigurationManage covers services, `*` and the global rule.
  if (hasGlobalConfigurationManage(user)) return { allowed: true };
  if (holdsSecretUseRule(user)) return { allowed: true };
  return {
    allowed: false,
    secretFields: keptSecrets,
    destinationFields: changedDestinations,
    message: formatDestinationSecretDenial({
      secretFields: keptSecrets,
      destinationFields: changedDestinations,
    }),
  };
}

/** Throwing wrapper used by the router: FORBIDDEN naming the field paths. */
export function assertDestinationSecretsAllowed(
  input: DestinationSecretAccessInput,
): void {
  const verdict = resolveDestinationSecretAccess(input);
  if (!verdict.allowed) {
    throw new ORPCError("FORBIDDEN", {
      message: verdict.message,
      data: {
        secretFields: verdict.secretFields,
        destinationFields: verdict.destinationFields,
      },
    });
  }
}
