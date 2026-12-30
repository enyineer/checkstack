import { declaringPluginId } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import type React from "react";
import {
  createSlot,
  extensionScope,
  type Extension,
} from "@checkstack/frontend-api";
import type { DeclaringPlugin } from "@checkstack/common";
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
  /**
   * The environment the buckets are of: `null` = the runs without one,
   * `undefined` = every environment.
   */
  environmentId?: string | null;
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
export const HealthCheckDiagramSlot = createSlot<HealthCheckDiagramSlotContext>({ plugin: pluginMetadata, id: "diagram" });

// =============================================================================
// DIAGRAM EXTENSION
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
 * A diagram for the checks of ONE plugin's strategies. The component gets the
 * buckets with your aggregated result type (inferred from its props) and
 * renders only for checks of the plugin's strategies; pass `strategyId` (the
 * strategy's local id) when the plugin owns several strategies and the diagram
 * fits only one.
 *
 * @example
 * ```tsx
 * // In your plugin's frontend package, under `extensions`:
 * defineDiagramExtension({
 *   plugin: pluginMetadata,
 *   id: "response-chart", // -> "healthcheck-http.response-chart"
 *   strategyId: "http",
 *   component: HttpAggregatedChart,
 * });
 * ```
 */
export function defineDiagramExtension<TAggregatedResult = unknown>({
  plugin,
  id,
  strategyId,
  component: Component,
}: {
  /** The plugin that owns the strategy (its `pluginMetadata`). */
  plugin: DeclaringPlugin;
  /** Id within the plugin. */
  id: string;
  /** Local id of the one strategy the diagram fits; default: all of the plugin. */
  strategyId?: string;
  component: React.ComponentType<
    HealthCheckDiagramSlotContext<TAggregatedResult>
  >;
}): Extension<typeof HealthCheckDiagramSlot> {
  const pluginId = declaringPluginId({
    plugin,
    what: "defineDiagramExtension",
    args: { id, component: Component },
  });
  return extensionScope({ plugin }).slot(HealthCheckDiagramSlot, {
    id,
    component: (ctx: HealthCheckDiagramSlotContext) => {
      if (
        !diagramMatchesStrategy({
          ctxStrategyId: ctx.strategyId,
          pluginId,
          strategyId,
        })
      ) {
        return;
      }
      return (
        <Component
          {...(ctx as HealthCheckDiagramSlotContext<TAggregatedResult>)}
        />
      );
    },
  });
}
