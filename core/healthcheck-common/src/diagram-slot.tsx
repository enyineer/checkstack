import type React from "react";
import { createSlot, createSlotExtension } from "@checkstack/frontend-api";
import type { PluginMetadata } from "@checkstack/common";
import type { AggregatedBucket } from "./schemas";

// =============================================================================
// TYPE DEFINITIONS
// =============================================================================

/**
 * Extends AggregatedBucket with typed aggregatedResult.
 */
export type TypedAggregatedBucket<TAggregatedResult> = Omit<
  AggregatedBucket,
  "aggregatedResult"
> & {
  aggregatedResult?: TAggregatedResult;
};

/**
 * Context for health check diagram visualization.
 * Always contains aggregated bucket data for consistent chart rendering.
 */
export interface HealthCheckDiagramSlotContext<TAggregatedResult = unknown> {
  systemId: string;
  configurationId: string;
  strategyId: string;
  buckets: TypedAggregatedBucket<TAggregatedResult>[];
}

// =============================================================================
// SLOT DEFINITION
// =============================================================================

/**
 * Extension slot for custom health check diagrams.
 * Strategy plugins can contribute their own visualizations for check results.
 *
 * The context always contains aggregated bucket data. The platform's
 * cross-tier aggregation engine automatically selects the appropriate
 * data source (raw, hourly, or daily) and aggregates it to a fixed
 * number of target points for consistent chart rendering.
 */
export const HealthCheckDiagramSlot = createSlot<HealthCheckDiagramSlotContext>(
  "healthcheck.diagram",
);

// =============================================================================
// DIAGRAM EXTENSION FACTORY
// =============================================================================

/**
 * Whether a diagram extension of `pluginId` (optionally narrowed to one of its
 * strategies) applies to a check whose strategy is `ctxStrategyId`.
 *
 * A check's `strategyId` is QUALIFIED by the owning plugin
 * (`<pluginId>.<strategy id>`, e.g. `healthcheck-http.http`), so comparing it
 * with the bare plugin id never matches.
 */
export function diagramMatchesStrategy({
  ctxStrategyId,
  pluginId,
  strategyId,
}: {
  ctxStrategyId: string;
  pluginId: string;
  strategyId?: string;
}): boolean {
  if (strategyId !== undefined)
    return ctxStrategyId === `${pluginId}.${strategyId}`;
  return ctxStrategyId.startsWith(`${pluginId}.`);
}

/**
 * Factory that creates a pre-typed diagram extension helper for a strategy.
 * Strategies call this once in their FRONTEND package to get a typed helper.
 * The diagram renders only for checks of the plugin's strategies; pass
 * `strategyId` (the strategy's unqualified id) when the plugin owns several
 * strategies and the diagram fits only one.
 *
 * @example
 * ```tsx
 * // In @checkstack/healthcheck-http-frontend
 * const createHttpDiagramExtension = createDiagramExtensionFactory<
 *   HttpAggregatedResult
 * >(pluginMetadata, "http");
 *
 * createHttpDiagramExtension({
 *   id: "http-check.response-chart",
 *   component: HttpAggregatedChart,
 * });
 * ```
 */
export function createDiagramExtensionFactory<TAggregatedResult = unknown>(
  strategyMetadata: PluginMetadata,
  strategyId?: string,
) {
  return function createDiagramExtension(options: {
    id: string;
    /** Component for aggregated bucket data visualization */
    component: React.ComponentType<
      HealthCheckDiagramSlotContext<TAggregatedResult>
    >;
  }) {
    return createSlotExtension(HealthCheckDiagramSlot, {
      id: options.id,
      component: (ctx: HealthCheckDiagramSlotContext) => {
        if (
          !diagramMatchesStrategy({
            ctxStrategyId: ctx.strategyId,
            pluginId: strategyMetadata.pluginId,
            strategyId,
          })
        ) {
          return;
        }

        const Component = options.component;
        return (
          <Component
            {...(ctx as HealthCheckDiagramSlotContext<TAggregatedResult>)}
          />
        );
      },
    });
  };
}
