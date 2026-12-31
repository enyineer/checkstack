import { pluginMetadata } from "@checkstack/automation-common";
import { createSingleOwnerExtensionPoint } from "@checkstack/backend-api";

/**
 * The live health state of one system, as the automation sensing layer reads it
 * (`{{ health.system.status }}`, the `for:` dwell gate).
 *
 * automation-backend OWNS this shape; the plugin that owns health checks
 * SUPPLIES it by registering a {@link AutomationHealthStateProvider}, so the
 * automation platform never imports a health-check package (see
 * dependencies.md).
 */
export interface AutomationHealthState {
  /** `unknown` when nothing has been measured yet. */
  status: string;
  inStatusSince: Date | string | null;
  inStatusForMs: number;
  latencyMs?: number;
  avgLatencyMs?: number;
  p95LatencyMs?: number;
  successRate?: number;
  lastRunAt?: Date | string;
  inMaintenance: boolean;
  /** Count of aggregate status transitions in the trailing window (flapping). */
  transitionsInWindow: number;
  /** The window (minutes) `transitionsInWindow` was counted over. */
  transitionWindowMinutes: number;
  evaluatedAt: Date | string;
}

/** Reads live health state for the automation sensing layer. */
export interface AutomationHealthStateProvider {
  getHealthState(input: {
    systemId: string;
    configurationId?: string;
    /** Trailing window (minutes) for `transitionsInWindow`. Default 60. */
    transitionWindowMinutes?: number;
  }): Promise<AutomationHealthState>;
  /**
   * Bulk variant: one evaluation timestamp for every system. An id may be the
   * bare `"<systemId>"` (the rollup) or `"<systemId>::<environmentId>"` (a
   * per-environment slice); the provider resolves it opaquely.
   */
  getBulkHealthState(input: {
    systemIds: string[];
    transitionWindowMinutes?: number;
  }): Promise<{ states: Record<string, AutomationHealthState> }>;
}

export interface AutomationHealthStateExtensionPoint {
  register(provider: AutomationHealthStateProvider): void;
}

/**
 * Supply the live health state that the automation sensing layer reads, so
 * automation-backend needs no health-check import.
 */
export const automationHealthStateExtensionPoint =
  createSingleOwnerExtensionPoint<AutomationHealthStateExtensionPoint>({
    plugin: pluginMetadata,
    id: "healthState",
    contributions: { register: "call" },
    description: "Supply the live health state that the automation sensing layer reads, so automation-backend needs no health-check import.",
    since: "1.0.0",
  });
