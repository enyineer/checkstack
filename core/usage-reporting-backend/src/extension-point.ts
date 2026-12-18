import {
  createOwnedRegistry,
  type ExtensionPointFactory,
} from "@checkstack/backend-api";
import { resolveText } from "@checkstack/common";
import type {
  FeatureCounterDefinition,
  FeatureGaugeDefinition,
  MetricConsentLevel,
  MetricLabels,
  SizeMetricDefinition,
  UsageCounter,
  UsageMetricsExtensionPoint,
} from "@checkstack/usage-reporting-backend-api";
import { FEATURE_KEY_PATTERN } from "@checkstack/usage-reporting-common";

export const LABEL_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_:.-]{0,63}$/;
const NAME_PATTERN = /^[a-zA-Z0-9_-]{1,60}$/;

/** The consent-preview description of one registered metric (Text resolved). */
export interface RegisteredMetricInfo {
  key: string;
  kind: "size" | "gauge" | "counter";
  level: MetricConsentLevel;
  label: string;
  description: string;
  unit?: string;
}
export interface RegisteredSize {
  key: string;
  level: MetricConsentLevel;
  collect: SizeMetricDefinition["collect"];
}
export interface RegisteredGauge {
  prefix: string;
  collect: FeatureGaugeDefinition["collect"];
  /** Whether a label key may be reported. */
  allows: (label: string) => boolean;
}

/** A label passes the platform pattern AND the metric's own allow-list. */
const labelAllowed = ({
  label,
  labels,
}: {
  label: string;
  labels: MetricLabels | undefined;
}): boolean => {
  if (!LABEL_PATTERN.test(label)) return false;
  if (labels === undefined) return true;
  return Array.isArray(labels)
    ? (labels as readonly string[]).includes(label)
    : (labels as RegExp).test(label);
};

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


/** Record the consent-preview description of one metric (Text resolved). */
const describeMetric = ({
  infos,
  kind,
  key,
  level,
  definition,
}: {
  infos: Map<string, RegisteredMetricInfo>;
  kind: RegisteredMetricInfo["kind"];
  key: string;
  level: MetricConsentLevel;
  definition: {
    label: SizeMetricDefinition["label"];
    description: SizeMetricDefinition["description"];
    unit?: SizeMetricDefinition["unit"];
  };
}): void => {
  infos.set(`${kind}:${key}`, {
    key,
    kind,
    level,
    label: resolveText(definition.label),
    description: resolveText(definition.description),
    unit: definition.unit === undefined ? undefined : resolveText(definition.unit),
  });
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
  const labelFolds = new Map<string, string>();
  // Metric keys are `<pluginId>.<name>` ("prefix"): the contributor passes its
  // local name. A duplicate throws naming both plugins; an uninstalled
  // plugin's metrics (and the label folds derived from them) leave with it.
  const infos = new Map<string, RegisteredMetricInfo>();
  const sizes = createOwnedRegistry<{
    id: string;
    level: MetricConsentLevel;
    collect: SizeMetricDefinition["collect"];
  }>({
    name: "usage-reporting.size",
    idMode: "prefix",
    onRemoved: ({ id }) => {
      infos.delete(`size:${id}`);
    },
  });
  const gauges = createOwnedRegistry<{
    id: string;
    labels: MetricLabels | undefined;
    collect: FeatureGaugeDefinition["collect"];
  }>({
    name: "usage-reporting.gauge",
    idMode: "prefix",
    onRemoved: ({ id }) => {
      labelFolds.delete(id);
      infos.delete(`gauge:${id}`);
    },
  });
  const counters = createOwnedRegistry<{
    id: string;
    labels: MetricLabels | undefined;
  }>({
    name: "usage-reporting.counter",
    idMode: "prefix",
    onRemoved: ({ id }) => {
      labelFolds.delete(id);
      infos.delete(`counter:${id}`);
    },
  });
  let sink: CounterSink | undefined;

  const extensionPoint: ExtensionPointFactory<UsageMetricsExtensionPoint> = ({
    plugin: meta,
  }) => {
    const registerSize = (definition: SizeMetricDefinition): void => {
      const key = claim({ pluginId: meta.pluginId, name: definition.name, kind: "size" });
      const level = definition.level ?? "basic";
      sizes.register({
        owner: meta,
        definition: { id: definition.name, level, collect: definition.collect },
      });
      describeMetric({ infos, kind: "size", key, level, definition });
    };
    const registerGauge = (definition: FeatureGaugeDefinition): void => {
      const prefix = claim({ pluginId: meta.pluginId, name: definition.name, kind: "gauge" });
      gauges.register({
        owner: meta,
        definition: {
          id: definition.name,
          labels: definition.labels,
          collect: definition.collect,
        },
      });
      describeMetric({ infos, kind: "gauge", key: prefix, level: "usage", definition });
      if (definition.pluginScopedLabels) {
        labelFolds.set(prefix, validFold({ fold: definition.pluginScopedLabels.foldInto }));
      }
    };
    const registerCounter = (definition: FeatureCounterDefinition): UsageCounter => {
      const base = claim({ pluginId: meta.pluginId, name: definition.name, kind: "counter" });
      counters.register({
        owner: meta,
        definition: { id: definition.name, labels: definition.labels },
      });
      describeMetric({ infos, kind: "counter", key: base, level: "usage", definition });
      if (definition.pluginScopedLabels) {
        labelFolds.set(base, validFold({ fold: definition.pluginScopedLabels.foldInto }));
      }
      return {
        increment(props) {
          // Dropped once the owning plugin is uninstalled (a stale handle).
          if (sink === undefined || !counters.has(base)) return;
          try {
            const label = props?.label;
            if (
              label !== undefined &&
              !labelAllowed({ label, labels: definition.labels })
            ) {
              return;
            }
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
    sizes: (): RegisteredSize[] =>
      sizes.entries().map(({ id, definition }) => ({
        key: id,
        level: definition.level,
        collect: definition.collect,
      })),
    gauges: (): RegisteredGauge[] =>
      gauges.entries().map(({ id, definition }) => ({
        prefix: id,
        collect: definition.collect,
        allows: (label) => labelAllowed({ label, labels: definition.labels }),
      })),
    /** Every registered metric, described for the consent preview. */
    metrics: (): RegisteredMetricInfo[] =>
      [...infos.values()].toSorted((a, b) => a.key.localeCompare(b.key)),
    /** Base key (`<pluginId>.<name>`) -> label to fold third-party labels into. */
    labelFolds: (): ReadonlyMap<string, string> => labelFolds,
    attachSink(next: CounterSink | undefined) {
      sink = next;
    },
  };
}

export type UsageMetricsRegistry = ReturnType<typeof createUsageMetricsRegistry>;
