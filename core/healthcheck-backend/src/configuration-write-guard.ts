import { ORPCError } from "@orpc/server";
import type {
  CollectorRegistry,
  HealthCheckRegistry,
} from "@checkstack/backend-api";
import {
  validateVersionedConfigStrict,
  type ConfigurationIssue,
} from "./validate-configuration";

/**
 * Write-time guards shared by every entry point that stores a health-check
 * configuration. A stored `strategyId` that no registered strategy answers to
 * (a typo such as `healthcheck-tcp` for `healthcheck-tcp.tcp`, or an
 * uninstalled plugin) makes the check schedule but never run, so it is refused
 * at the door with a BAD_REQUEST instead.
 *
 * Strategy and collector ids are fully qualified: `<pluginId>.<id>`, as listed
 * by `healthcheck/getStrategies` / `getCollectors`.
 */

const formatIssue = ({ path, message }: ConfigurationIssue): string =>
  path.length > 0 ? `${path.join(".")}: ${message}` : message;

const badRequest = ({ message }: { message: string }): ORPCError<"BAD_REQUEST", undefined> =>
  new ORPCError("BAD_REQUEST", { message });

/** Throws BAD_REQUEST when the strategy id is not registered. */
export function assertStrategyRegistered({
  strategyId,
  registry,
}: {
  strategyId: string;
  registry: HealthCheckRegistry;
}): void {
  // The SAME lookup the executor runs, so "accepted here" means "runnable".
  if (registry.getStrategy(strategyId)) return;
  const known = registry
    .getStrategiesWithMeta()
    .map((s) => s.qualifiedId)
    .join(", ");
  throw badRequest({
    message: `Unknown health-check strategy "${strategyId}". Available: ${known || "(none)"}.`,
  });
}

/** Throws BAD_REQUEST when any collector id is not registered. */
export function assertCollectorsRegistered({
  collectorIds,
  collectorRegistry,
}: {
  collectorIds: ReadonlyArray<string>;
  collectorRegistry: CollectorRegistry;
}): void {
  if (collectorIds.length === 0) return;
  for (const collectorId of collectorIds) {
    if (collectorRegistry.getCollector(collectorId)) continue;
    const known = collectorRegistry
      .getCollectors()
      .map((c) => c.qualifiedId)
      .join(", ");
    throw badRequest({
      message: `Unknown collector "${collectorId}". Available: ${known || "(none)"}.`,
    });
  }
}

/**
 * A NEW configuration: its strategy and collectors exist, and its strategy
 * config and each collector config pass the strict schemas (the same
 * migrate-then-strict check the GitOps apply and `validateConfiguration` use).
 * Semantic and duplicate checks are NOT repeated here: the AI/GitOps callers
 * run them already and the duplicate guard runs inside the write.
 */
export async function assertNewConfigurationValid({
  input,
  registry,
  collectorRegistry,
}: {
  input: {
    strategyId: string;
    config: Record<string, unknown>;
    collectors?: ReadonlyArray<{ collectorId: string; config: Record<string, unknown> }>;
  };
  registry: HealthCheckRegistry;
  collectorRegistry: CollectorRegistry;
}): Promise<void> {
  assertStrategyRegistered({ strategyId: input.strategyId, registry });
  const collectors = input.collectors ?? [];
  assertCollectorsRegistered({
    collectorIds: collectors.map((entry) => entry.collectorId),
    collectorRegistry,
  });

  const strategy = registry.getStrategy(input.strategyId);
  const issues: ConfigurationIssue[] = [];
  if (strategy) {
    const result = await validateVersionedConfigStrict({
      config: strategy.config,
      value: input.config,
      basePath: ["config"],
    });
    if (!result.ok) issues.push(...result.issues);
  }
  for (const [index, entry] of collectors.entries()) {
    const registered = collectorRegistry.getCollector(entry.collectorId);
    if (!registered) continue;
    const result = await validateVersionedConfigStrict({
      config: registered.collector.config,
      value: entry.config,
      basePath: ["collectors", index, "config"],
    });
    if (!result.ok) issues.push(...result.issues);
  }
  if (issues.length > 0) {
    throw badRequest({
      message: `Invalid health-check configuration: ${issues.map((i) => formatIssue(i)).join("; ")}`,
    });
  }
}

/**
 * An UPDATE: only what the edit CHANGES is checked, so a stored check whose
 * plugin was uninstalled can still be renamed, paused or deleted. A strategy id
 * equal to the stored one, and collector entries already stored, pass.
 */
export function assertUpdateReferencesRegistered({
  body,
  stored,
  registry,
  collectorRegistry,
}: {
  body: {
    strategyId?: string;
    collectors?: ReadonlyArray<{ collectorId: string }>;
  };
  stored: { strategyId: string; collectors?: ReadonlyArray<{ collectorId: string }> | null } | undefined;
  registry: HealthCheckRegistry;
  collectorRegistry: CollectorRegistry;
}): void {
  if (body.strategyId !== undefined && body.strategyId !== stored?.strategyId) {
    assertStrategyRegistered({ strategyId: body.strategyId, registry });
  }
  const storedCollectorIds = new Set((stored?.collectors ?? []).map((c) => c.collectorId));
  assertCollectorsRegistered({
    collectorIds: (body.collectors ?? [])
      .map((entry) => entry.collectorId)
      .filter((id) => !storedCollectorIds.has(id)),
    collectorRegistry,
  });
}
