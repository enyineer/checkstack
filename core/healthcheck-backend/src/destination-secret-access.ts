import type { z } from "zod";
import { ORPCError } from "@orpc/server";
import { mergeConfigSecrets, type AuthUser } from "@checkstack/backend-api";
import type { CollectorConfigEntry } from "@checkstack/healthcheck-common";
import {
  authorizeStoredSecretUse,
  type StoredSecretAuthorization,
  type StoredSecretScope,
} from "@checkstack/secrets-common";
import {
  isHealthcheckSecretMarker,
  type GetCollectorSchema,
} from "./config-secrets";
import { hasGlobalConfigurationManage } from "./secret-reference-access";

/**
 * Write-time and test-time guard against sending a STORED credential somewhere
 * new (the health-check side of the shared rule in `@checkstack/secrets-common`).
 *
 * The editor round-trips a redacted config, so a blank secret means "keep the
 * stored value". A team-scoped manager could otherwise use a credential they
 * never saw at an address they choose. Refused, unless the caller is a service,
 * holds the global configuration manage rule or
 * `secrets.secret-reference.operate` (or `*`):
 *
 * - a changed address (`x-destination`, or `x-step-destination` for the URL of
 *   a flow step) while a stored secret is kept;
 * - a stored secret put into another field, another collector entry, or a check
 *   of another type;
 * - a changed script, step or other text that can read a kept `secretEnv` entry.
 *
 * The check spans the WHOLE configuration, because the strategy's credentials
 * go to the addresses its collectors name.
 *
 * Handler-enforced (no instanceAccess mode can express it); pinned by
 * `destination-secret-access.test.ts` and surfaced via `accessNote` on
 * `updateConfiguration` and `testNow`.
 */

/** A saved check. */
interface StoredCheck {
  strategyId: string;
  config: Record<string, unknown>;
  collectors?: CollectorConfigEntry[];
}

export interface DestinationSecretAccessInput {
  user: AuthUser | undefined;
  stored: StoredCheck;
  /** What is saved or tested. An omitted part keeps its stored value. */
  incoming: Partial<StoredCheck>;
  getStrategySchema: (strategyId: string) => z.ZodTypeAny | undefined;
  getCollectorSchema: GetCollectorSchema;
}

/** PURE decision for a configuration update or a test of an edited check. */
export function resolveDestinationSecretAccess({
  user,
  stored,
  incoming,
  getStrategySchema,
  getCollectorSchema,
}: DestinationSecretAccessInput): StoredSecretAuthorization {
  const strategyId = incoming.strategyId ?? stored.strategyId;
  const scopes: StoredSecretScope[] = [];
  /** Without its plugin a scope has no schema; the service keeps it as stored. */
  const addScope = ({
    path,
    schema,
    before,
    sameType,
    after,
  }: {
    path: string;
    schema: z.ZodTypeAny | undefined;
    before: Record<string, unknown> | undefined;
    sameType: boolean;
    after: Record<string, unknown>;
  }): void => {
    if (!schema) return;
    scopes.push(
      sameType
        ? { path, schema, stored: before, incoming: after }
        : {
            path,
            schema,
            stored: undefined,
            // The save fills a blank secret in from the saved check even when
            // its type changed. Fill it in here too, so it shows up as a stored
            // value in a new place.
            incoming: mergeConfigSecrets({ schema, incoming: after, stored: before }),
          },
    );
  };

  addScope({
    path: "config",
    schema: getStrategySchema(strategyId),
    before: stored.config,
    sameType: strategyId === stored.strategyId,
    after: incoming.config ?? stored.config,
  });
  const storedById = new Map(
    (stored.collectors ?? []).map((entry) => [entry.id, entry]),
  );
  for (const entry of incoming.collectors ?? stored.collectors ?? []) {
    // An exact copy of a stored entry is no new use of its secrets.
    const before =
      storedById.get(entry.id) ??
      stored.collectors?.find(
        (candidate) =>
          candidate.collectorId === entry.collectorId &&
          Bun.deepEquals(candidate.config, entry.config),
      );
    addScope({
      path: `collectors[${entry.id}]`,
      schema: getCollectorSchema(entry.collectorId),
      before: before?.config,
      sameType: before?.collectorId === entry.collectorId,
      after: entry.config,
    });
  }
  return authorizeStoredSecretUse({
    principal: user,
    holdsGlobalManage: hasGlobalConfigurationManage(user),
    scopes,
    isStoredHandle: isHealthcheckSecretMarker,
  });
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
