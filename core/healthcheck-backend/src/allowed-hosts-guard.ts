import { ORPCError } from "@orpc/server";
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

const connectionOf = ({ strategyId, config, collectors }: CheckConnectionConfig) => ({
  strategyId,
  config,
  collectors: (collectors ?? []).map((entry) => ({
    collectorId: entry.collectorId,
    config: entry.config,
  })),
});

/**
 * Why `next` may not be stored or tested without a list of allowed hosts, or
 * `undefined` when it may (the rule is {@link findMissingAllowedHosts}).
 *
 * Kept secrets must already be put back into `next`: a blank one counts as
 * "has none". A check stored before this rule keeps running, and a write that
 * leaves its connection as it is (a rename, a GitOps sync of unchanged YAML)
 * still passes; the first edit of its settings asks for the list.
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
  if (stored && Bun.deepEquals(connectionOf(next), connectionOf(stored))) return undefined;
  return findMissingAllowedHosts({
    strategy: { schema: strategy.config.schema, config: next.config },
    collectors: (next.collectors ?? []).flatMap((entry) => {
      const schema = collectorRegistry.getCollector(entry.collectorId)?.collector.config.schema;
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
