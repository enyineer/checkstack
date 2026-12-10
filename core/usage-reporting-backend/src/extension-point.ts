import {
  createExtensionPoint,
  type ExtensionPointFactory,
} from "@checkstack/backend-api";
import { FEATURE_KEY_PATTERN } from "@checkstack/usage-reporting-common";

/** A counter handle: `increment` is synchronous, cheap and never throws. */
export interface UsageCounter {
  /**
   * Add to the counter. `label` is an id from a closed vocabulary (a strategy
   * id, a tool name) - NEVER user-supplied text. A bad label is dropped.
   */
  increment(props?: { label?: string; by?: number }): void;
}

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

export interface SizeMetricDefinition {
  /** The noun, e.g. `systems`; reported as `<pluginId>.<key>` in a bucket. */
  key: string;
  /** The exact current count; the platform buckets it. Basic level. */
  collect: () => Promise<number>;
}

export interface FeatureGaugeDefinition {
  /** The counter name, e.g. `configurations_by_strategy`. */
  name: string;
  /**
   * Current counts by id label (e.g. strategy id -> number of health checks),
   * read when a report is built. Usage level.
   */
  collect: () => Promise<Record<string, number>>;
  /** Set when the labels are ids owned by a plugin (strategy ids, tool names). */
  pluginScopedLabels?: PluginScopedLabels;
}

export interface FeatureCounterDefinition {
  /** The counter name, e.g. `incidents_opened`. */
  name: string;
  /** Set when the labels are ids owned by a plugin (strategy ids, tool names). */
  pluginScopedLabels?: PluginScopedLabels;
}

/**
 * Domain plugins contribute usage metrics through this extension point; the
 * usage reporting platform plugin imports no domain plugin. Everything is
 * inert unless an admin opted in at the matching level:
 * - sizes: read at report time, basic level;
 * - gauges and counters: usage level (an increment while off is a no-op).
 */
export interface UsageMetricsExtensionPoint {
  /** A size metric: the exact current count, bucketed by the platform. */
  register(definition: { kind: "size" } & SizeMetricDefinition): void;
  /** A gauge: current counts by id label, read when a report is built. */
  register(definition: { kind: "gauge" } & FeatureGaugeDefinition): void;
  /** A counter. Returns the handle to call `increment` on at runtime. */
  register(definition: { kind: "counter" } & FeatureCounterDefinition): UsageCounter;
}

/**
 * Contribute usage metrics (sizes, gauges, counters) to opt-in usage
 * reporting.
 */
export const usageMetricsExtensionPoint =
  createExtensionPoint<UsageMetricsExtensionPoint>(
    "usage-reporting.metric",
  );

export const LABEL_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_:.-]{0,63}$/;
const NAME_PATTERN = /^[a-zA-Z0-9_-]{1,60}$/;

export interface RegisteredSize {
  key: string;
  collect: () => Promise<number>;
}
export interface RegisteredGauge {
  prefix: string;
  collect: () => Promise<Record<string, number>>;
}

type CounterSink = (props: { key: string; by: number }) => void;

const claim = ({
  pluginId,
  name,
  kind,
}: {
  pluginId: string;
  name: string;
  kind: string;
}): string => {
  if (!NAME_PATTERN.test(name)) {
    throw new Error(
      `usage metric ${kind} "${name}" from "${pluginId}" must match ${NAME_PATTERN}`,
    );
  }
  const key = `${pluginId}.${name}`;
  if (!FEATURE_KEY_PATTERN.test(key)) {
    throw new Error(`usage metric key "${key}" is not a valid key`);
  }
  return key;
};


const validFold = ({ fold }: { fold: string }): string => {
  if (!LABEL_PATTERN.test(fold)) {
    throw new Error(`usage metric foldInto "${fold}" must match ${LABEL_PATTERN}`);
  }
  return fold;
};

/**
 * The registry behind the extension point. Counters are buffered behind a sink
 * that the platform attaches in `init`; increments before that are dropped
 * (nothing is collected before the consent state is known anyway).
 */
export function createUsageMetricsRegistry() {
  const sizes = new Map<string, RegisteredSize>();
  const gauges = new Map<string, RegisteredGauge>();
  const counterKeys = new Set<string>();
  const labelFolds = new Map<string, string>();
  let sink: CounterSink | undefined;

  const extensionPoint: ExtensionPointFactory<UsageMetricsExtensionPoint> = ({
    plugin: meta,
  }) => {
    const registerSize = (definition: SizeMetricDefinition): void => {
      const key = claim({ pluginId: meta.pluginId, name: definition.key, kind: "size" });
      if (sizes.has(key)) throw new Error(`size metric "${key}" is already registered`);
      sizes.set(key, { key, collect: definition.collect });
    };
    const registerGauge = (definition: FeatureGaugeDefinition): void => {
      const prefix = claim({ pluginId: meta.pluginId, name: definition.name, kind: "gauge" });
      if (gauges.has(prefix)) throw new Error(`gauge "${prefix}" is already registered`);
      gauges.set(prefix, { prefix, collect: definition.collect });
      if (definition.pluginScopedLabels) {
        labelFolds.set(prefix, validFold({ fold: definition.pluginScopedLabels.foldInto }));
      }
    };
    const registerCounter = (definition: FeatureCounterDefinition): UsageCounter => {
      const base = claim({ pluginId: meta.pluginId, name: definition.name, kind: "counter" });
      if (counterKeys.has(base)) throw new Error(`counter "${base}" is already registered`);
      counterKeys.add(base);
      if (definition.pluginScopedLabels) {
        labelFolds.set(base, validFold({ fold: definition.pluginScopedLabels.foldInto }));
      }
      return {
        increment(props) {
          if (sink === undefined) return;
          try {
            const label = props?.label;
            if (label !== undefined && !LABEL_PATTERN.test(label)) return;
            const by = props?.by ?? 1;
            if (!Number.isFinite(by) || by <= 0) return;
            sink({ key: label === undefined ? base : `${base}.${label}`, by: Math.trunc(by) });
          } catch {
            // A usage counter must never affect the caller.
          }
        },
      };
    };
    function register(definition: { kind: "size" } & SizeMetricDefinition): void;
    function register(definition: { kind: "gauge" } & FeatureGaugeDefinition): void;
    function register(definition: { kind: "counter" } & FeatureCounterDefinition): UsageCounter;
    function register(
      definition:
        | ({ kind: "size" } & SizeMetricDefinition)
        | ({ kind: "gauge" } & FeatureGaugeDefinition)
        | ({ kind: "counter" } & FeatureCounterDefinition),
    ): UsageCounter | void {
      switch (definition.kind) {
        case "size": {
          return registerSize(definition);
        }
        case "gauge": {
          return registerGauge(definition);
        }
        case "counter": {
          return registerCounter(definition);
        }
      }
    }
    return { register };
  };

  return {
    extensionPoint,
    sizes: (): RegisteredSize[] => [...sizes.values()],
    gauges: (): RegisteredGauge[] => [...gauges.values()],
    /** Base key (`<pluginId>.<name>`) -> label to fold third-party labels into. */
    labelFolds: (): ReadonlyMap<string, string> => labelFolds,
    attachSink(next: CounterSink | undefined) {
      sink = next;
    },
  };
}

export type UsageMetricsRegistry = ReturnType<typeof createUsageMetricsRegistry>;
