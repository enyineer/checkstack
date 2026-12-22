import { ORPCError } from "@orpc/server";
import type {
  CollectorRegistry,
  HealthCheckRegistry,
} from "@checkstack/healthcheck-backend-api";
import {
  storedCollectorConfig,
  validateVersionedConfigStrict,
  type StoredConfigurationConfigs,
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

/**
 * An UPDATE that changes the strategy config or the collector list: the new
 * values pass the same migrate-then-strict schemas a create does, so an unknown
 * key (a typo the schema would silently drop) or a wrong type is refused with
 * a BAD_REQUEST instead of being stored.
 *
 * Edits that touch neither (a rename, a pause, an interval change) skip this,
 * and so does a strategy or collector nothing is registered for (a stored check
 * whose plugin was uninstalled must stay maintainable; a NEWLY referenced
 * unregistered id is already refused by {@link assertUpdateReferencesRegistered}).
 *
 * A field that still holds its stored value may exceed a limit a newer release
 * tightened, so editing one field of an old check never fails on another.
 *
 * `restoreSecrets` puts the stored secrets back into the incoming slice first:
 * reads are redacted, so a kept secret arrives blank/absent and would otherwise
 * fail a required-secret check even though the write preserves it. The restored
 * values are used to validate only and are never returned.
 */
export async function assertUpdatedConfigurationValid({
  body,
  stored,
  registry,
  collectorRegistry,
  restoreSecrets,
}: {
  body: {
    strategyId?: string;
    config?: Record<string, unknown>;
    collectors?: ReadonlyArray<{ id?: string; collectorId: string; config: Record<string, unknown> }>;
  };
  stored: ({ strategyId: string } & StoredConfigurationConfigs) | undefined;
  registry: HealthCheckRegistry;
  collectorRegistry: CollectorRegistry;
  restoreSecrets: (props: {
    strategyId: string;
    config: Record<string, unknown>;
    collectors: ReadonlyArray<{ id?: string; collectorId: string; config: Record<string, unknown> }> | undefined;
  }) => Promise<{
    config: Record<string, unknown>;
    collectors: ReadonlyArray<{ id?: string; collectorId: string; config: Record<string, unknown> }> | undefined;
  }>;
}): Promise<void> {
  if (!stored || (body.config === undefined && body.collectors === undefined)) {
    return;
  }
  const strategyId = body.strategyId ?? stored.strategyId;
  const restored = await restoreSecrets({
    strategyId,
    config: body.config ?? stored.config,
    collectors: body.collectors,
  });

  const issues: ConfigurationIssue[] = [];
  const strategy = registry.getStrategy(strategyId);
  if (strategy && body.config !== undefined) {
    const result = await validateVersionedConfigStrict({
      config: strategy.config,
      value: restored.config,
      stored: strategyId === stored.strategyId ? stored.config : undefined,
      basePath: ["config"],
    });
    if (!result.ok) issues.push(...result.issues);
  }
  for (const [index, entry] of (restored.collectors ?? []).entries()) {
    const registered = collectorRegistry.getCollector(entry.collectorId);
    if (!registered) continue;
    const result = await validateVersionedConfigStrict({
      config: registered.collector.config,
      value: entry.config,
      stored: storedCollectorConfig({ stored, entry }),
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
