import { ORPCError } from "@orpc/server";
import { listConfigSecrets } from "@checkstack/backend-api";
import { collectSecretReferenceNames } from "@checkstack/secrets-common";
import type { z } from "zod";
import {
  findMissingAllowedHosts,
  type CollectorRegistry,
  type HealthCheckRegistry,
} from "@checkstack/healthcheck-backend-api";

/** What decides where a check connects and which credentials it uses. */
export interface CheckConnectionConfig {
  strategyId: string;
  config: Record<string, unknown>;
  collectors?: ReadonlyArray<{
    collectorId: string;
    config: Record<string, unknown>;
  }> | null;
}

const isSecretReference = (value: string) =>
  collectSecretReferenceNames({ value }).length > 0;

/**
 * A config as the comparison sees it. Of a secret written into the config
 * itself only its place counts, not its value: the stored check holds a marker
 * where a manifest repeats the literal. A `${{ secrets.NAME }}` reference is
 * compared as it is.
 */
function comparable({
  schema,
  config,
}: {
  schema: z.ZodTypeAny | undefined;
  config: Record<string, unknown>;
}): unknown {
  if (!schema) return config;
  const inline = new Set(
    listConfigSecrets({ schema, data: config })
      .filter(({ value }) => typeof value !== "string" || !isSecretReference(value))
      .map(({ path }) => JSON.stringify(path)),
  );
  const copy = (value: unknown, path: Array<string | number>): unknown => {
    if (inline.has(JSON.stringify(path))) return "(secret)";
    if (Array.isArray(value)) return value.map((item, index) => copy(item, [...path, index]));
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, copy(item, [...path, key])]),
    );
  };
  return copy(config, []);
}

/**
 * Why `next` may not be stored or tested without a list of allowed hosts, or
 * `undefined` when it may (the rule is {@link findMissingAllowedHosts}).
 *
 * Kept secrets must already be put back into `next`: a blank one counts as
 * "has none". A check stored before this rule keeps running, and a write that
 * leaves its connection as it is (a rename, a GitOps sync of unchanged YAML, a
 * new value for a secret it already has) still passes; any other edit of its
 * settings asks for the list.
 */
export function missingAllowedHostsMessage({
  next,
  stored,
  registry,
  collectorRegistry,
}: {
  next: CheckConnectionConfig;
  stored: CheckConnectionConfig | undefined;
  registry: HealthCheckRegistry;
  collectorRegistry: CollectorRegistry;
}): string | undefined {
  const strategy = registry.getStrategy(next.strategyId);
  // Without its plugin a check cannot run, and nothing describes its fields.
  if (!strategy) return undefined;
  const collectorSchema = (collectorId: string) =>
    collectorRegistry.getCollector(collectorId)?.collector.config.schema;
  const connectionOf = ({ strategyId, config, collectors }: CheckConnectionConfig) => ({
    strategyId,
    config: comparable({ schema: registry.getStrategy(strategyId)?.config.schema, config }),
    collectors: (collectors ?? []).map((entry) => ({
      collectorId: entry.collectorId,
      config: comparable({ schema: collectorSchema(entry.collectorId), config: entry.config }),
    })),
  });
  if (stored && Bun.deepEquals(connectionOf(next), connectionOf(stored))) return undefined;
  return findMissingAllowedHosts({
    strategy: { schema: strategy.config.schema, config: next.config },
    collectors: (next.collectors ?? []).flatMap((entry) => {
      const schema = collectorSchema(entry.collectorId);
      return schema ? [{ schema, config: entry.config }] : [];
    }),
  });
}

/** Throws BAD_REQUEST with an issue on `config.allowedHosts`. */
export function assertAllowedHostsListed(
  input: Parameters<typeof missingAllowedHostsMessage>[0],
): void {
  const message = missingAllowedHostsMessage(input);
  if (message === undefined) return;
  throw new ORPCError("BAD_REQUEST", {
    message: `config.allowedHosts: ${message}`,
    data: { issues: [{ path: ["config", "allowedHosts"], message }] },
  });
}
