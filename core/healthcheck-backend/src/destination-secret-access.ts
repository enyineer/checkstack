import { z } from "zod";
import { ORPCError } from "@orpc/server";
import type { AuthUser } from "@checkstack/backend-api";
import {
  scanDestinationSecretScope,
  type DestinationSecretConflicts,
} from "@checkstack/secrets-backend";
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
 * `x-secret` field means "keep the stored value" (`mergeConfigSecrets`). Without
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

// The per-scope walk is the shared, domain-agnostic half in secrets-backend.
export type { DestinationSecretConflicts } from "@checkstack/secrets-backend";

/** Walk ONE scope (strategy config or a collector config). */
function scanScope(input: {
  schema: z.ZodTypeAny;
  incoming: unknown;
  stored: unknown;
  prefix: string;
  result: DestinationSecretConflicts;
}): void {
  scanDestinationSecretScope(input);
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
