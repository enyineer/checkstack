import { pluginMetadata } from "@checkstack/usage-reporting-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type { Text } from "@checkstack/common";

/** A counter handle: `increment` is synchronous, cheap and never throws. */
export interface UsageCounter {
  /**
   * Add to the counter. `label` is an id from a closed vocabulary (a strategy
   * id, a tool name) - NEVER user-supplied text. A bad label is dropped.
   */
  increment(props?: { label?: string; by?: number }): void;
}

/**
 * The opt-in consent level a metric belongs to. Levels are cumulative
 * (`usage` includes `basic`); the admin's consent preview lists every metric
 * under the level that sends it.
 *
 * Defaults, fixed for 1.0: a `size` is `basic`; a `gauge` and a `counter` are
 * `usage` (and can only be `usage`: they are per-feature behaviour, which the
 * `basic` category promises never to include).
 */
export type MetricConsentLevel = "basic" | "usage";

/**
 * Which labels a labelled metric accepts. A closed list or a pattern, so an
 * arbitrary string can never leave the instance as a key. Labels outside it
 * are dropped (counter) or skipped (gauge).
 */
export type MetricLabels = readonly string[] | RegExp;

/**
 * How a labelled metric keeps third-party identifiers out of a report. Labels
 * of such a metric begin with the owning plugin id (`<pluginId>.<rest>` for a
 * strategy id, `<pluginId>_<rest>` for a tool name). A label whose plugin is
 * not first-party is reported under `foldInto` instead, so the third party's
 * name never leaves the installation.
 */
export interface PluginScopedLabels {
  foldInto: string;
}

/** What every metric declares so the consent preview can describe it. */
export interface MetricDescription {
  /** The local metric name; reported as `<pluginId>.<name>`. */
  name: string;
  /** Short human name shown in the consent preview. */
  label: Text;
  /** What is counted and why it is not personal data. */
  description: Text;
  /** What one unit is (`"systems"`, `"calls"`); omit for plain counts. */
  unit?: Text;
}

/** Passed to every `collect`: aborted when the report build gives up on it. */
export interface MetricCollectContext {
  signal: AbortSignal;
}

export interface SizeMetricDefinition extends MetricDescription {
  /** `basic` (default) or `usage`. */
  level?: MetricConsentLevel;
  /** The exact current count; the platform buckets it. */
  collect(args: MetricCollectContext): Promise<number>;
}

export interface FeatureGaugeDefinition extends MetricDescription {
  level?: "usage";
  /** Allowed label keys; labels outside it are skipped. */
  labels?: MetricLabels;
  /**
   * Current counts by id label (e.g. strategy id -> number of health checks),
   * read when a report is built.
   */
  collect(args: MetricCollectContext): Promise<Record<string, number>>;
  /** Set when the labels are ids owned by a plugin (strategy ids, tool names). */
  pluginScopedLabels?: PluginScopedLabels;
}

export interface FeatureCounterDefinition extends MetricDescription {
  level?: "usage";
  /** Allowed `increment` labels; others are dropped. */
  labels?: MetricLabels;
  /** Set when the labels are ids owned by a plugin (strategy ids, tool names). */
  pluginScopedLabels?: PluginScopedLabels;
}

/**
 * Domain plugins contribute usage metrics through this extension point; the
 * usage reporting platform plugin imports no domain plugin. Everything is
 * inert unless an admin opted in at the metric's level (an increment while off
 * is a no-op).
 */
export interface UsageMetricsExtensionPoint {
  /** A size metric: the exact current count, bucketed by the platform. */
  register(definition: { kind: "size" } & SizeMetricDefinition): void;
  /** A gauge: current counts by id label, read when a report is built. */
  register(definition: { kind: "gauge" } & FeatureGaugeDefinition): void;
  /** A counter. Returns the handle to call `increment` on at runtime. */
  register(
    definition: { kind: "counter" } & FeatureCounterDefinition,
  ): UsageCounter;
}

/**
 * Contribute usage metrics (sizes, gauges, counters) to opt-in usage
 * reporting.
 */
export const usageMetricsExtensionPoint =
  createExtensionPoint<UsageMetricsExtensionPoint>({
    plugin: pluginMetadata,
    id: "metric",
    contributions: { register: "call" },
    description: "Contribute usage metrics (sizes, gauges, counters) to opt-in usage reporting.",
    since: "1.0.0",
  });
