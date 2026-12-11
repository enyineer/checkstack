import { createSlot, createSlotExtension } from "@checkstack/frontend-api";
import type { PluginMetadata } from "@checkstack/common";
import type { AggregatedBucket } from "@checkstack/healthcheck-common";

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
// EDITOR SECTION SLOTS
// =============================================================================

/**
 * A part of the health check editor that a plugin contributes. The editor page
 * has ONE Save: it writes the check first, then calls `save` of every
 * registered part. A part registers itself only while it holds unsaved
 * changes (`dirty`), so a clean section costs the Save nothing.
 */
export interface EditorSavePart {
  /** Stable id, e.g. `"anomaly.defaults"` (one registration per id). */
  id: string;
  /** Shown in the save result list, e.g. "Anomaly defaults". */
  label: string;
  /** Whether the part holds unsaved changes. */
  dirty: boolean;
  /**
   * The system whose settings sheet the part belongs to. Set by the editor
   * for `AssignmentSettingsSectionSlot` fillers (they need not set it), so
   * that system's row shows "Unsaved" until the page's Save.
   */
  systemId?: string;
  /**
   * Persist the part. Throw to report a failure: the page keeps the part
   * staged and offers Retry. In create mode `configurationId` is the id of
   * the check that was just created.
   */
  save: (ctx: { configurationId: string }) => Promise<void>;
}

/** Registers a part with the editor page; returns the unregister function. */
export type RegisterEditorPart = (part: EditorSavePart) => () => void;

/** Context of {@link HealthCheckEditorSectionSlot}. */
export interface HealthCheckEditorSectionContext {
  /** The check being edited; `undefined` while creating a new check. */
  configurationId?: string;
  strategyId: string;
  /** The caller cannot change the check (no access or a GitOps lock). */
  readOnly: boolean;
  registerPart: RegisterEditorPart;
}

/**
 * A titled section a plugin adds to the check editor's "More" area (check
 * level, e.g. "Anomaly defaults"). The filler renders its own title and
 * content and saves through `registerPart` - never with its own Save button.
 */
export const HealthCheckEditorSectionSlot =
  createSlot<HealthCheckEditorSectionContext>("healthcheck.editor.section");

/** Context of {@link AssignmentSettingsSectionSlot}. */
export interface AssignmentSettingsSectionContext {
  configurationId: string;
  systemId: string;
  /** The caller cannot change this system's assignment. */
  readOnly: boolean;
  registerPart: RegisterEditorPart;
}

/**
 * A titled section a plugin adds to the per-system settings sheet of the
 * check editor (e.g. "Anomaly exceptions"). Rendered only for a saved check.
 * Saves through `registerPart`, together with the page's one Save.
 *
 * Host contract: a filler holds its staged state in React state, so the editor
 * keeps it MOUNTED (hidden when the sheet is closed) for as long as the page
 * has unsaved changes; unmounting it unregisters and drops its part. The same
 * holds for {@link HealthCheckEditorSectionSlot} in a collapsed area.
 */
export const AssignmentSettingsSectionSlot =
  createSlot<AssignmentSettingsSectionContext>(
    "healthcheck.editor.assignment-section",
  );

// =============================================================================
// DIAGRAM EXTENSION FACTORY
// =============================================================================

/**
 * Factory that creates a pre-typed diagram extension helper for a strategy.
 * Strategies call this once in their common package to get a typed helper.
 *
 * @example
 * ```tsx
 * // In @checkstack/healthcheck-http-common
 * export const createHttpDiagramExtension = createDiagramExtensionFactory<
 *   HttpAggregatedResult
 * >(httpCheckMetadata);
 *
 * // In @checkstack/healthcheck-http-frontend
 * createHttpDiagramExtension({
 *   id: "http-check.response-chart",
 *   component: HttpAggregatedChart,
 * });
 * ```
 */
export function createDiagramExtensionFactory<TAggregatedResult = unknown>(
  strategyMetadata: PluginMetadata,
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
        // Only render for matching strategy
        if (ctx.strategyId !== strategyMetadata.pluginId) {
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
