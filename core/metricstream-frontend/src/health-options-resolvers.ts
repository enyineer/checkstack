import {
  normalizeOptionsResult,
  type OptionsResolver,
  type ResolverOption,
} from "@checkstack/ui";
import { countLabel } from "@checkstack/common";
import {
  defineOptionsResolverExtension,
  type OptionsResolverMetadata,
  type RpcApi,
} from "@checkstack/frontend-api";
import {
  MetricstreamApi,
  METRICSTREAM_METRIC_NAME_OPTIONS_RESOLVER,
  METRICSTREAM_LABEL_KEY_OPTIONS_RESOLVER,
  METRICSTREAM_LABEL_VALUE_OPTIONS_RESOLVER,
  METRICSTREAM_DENOMINATOR_LABEL_KEY_OPTIONS_RESOLVER,
  METRICSTREAM_DENOMINATOR_LABEL_VALUE_OPTIONS_RESOLVER,
  type StreamForPicker,
  type MetricNameInfo,
} from "@checkstack/metricstream-common";


/** What the options lists of the metric-stream health-check forms read. */
export interface ConfigOptionsResolverContext {
  rpcApi: RpcApi;
  /**
   * The strategy config of the check being edited (the editor's form host
   * values), so a collector-field list can follow the stream chosen in the
   * sibling strategy form.
   */
  strategyConfig: Readonly<Record<string, unknown>>;
}

/** How many metric names / label values to offer in a picker (server caps at 500). */
const PICKER_LIMIT = 200;

/** Map a stream summary to a picker option (value = id, label = name). */
export function streamToOption(stream: StreamForPicker): ResolverOption {
  return { value: stream.id, label: stream.name };
}

/**
 * Map a metric-name summary to a searchable-dropdown option. The label carries
 * the type + unit + series count so an operator can tell metrics apart.
 */
export function metricNameToOption(metric: MetricNameInfo): ResolverOption {
  const unit = metric.unit ? ` ${metric.unit}` : "";
  const label = `${metric.name} (${metric.type}${unit}, ${countLabel({ count: metric.seriesCount, singular: "series", plural: "series" })})`;
  return { value: metric.name, label };
}

/** Map a raw string (label key or value) to a picker option. */
export function stringToOption(value: string): ResolverOption {
  return { value, label: value };
}

/**
 * Read the stream the operator selected in the STRATEGY form. The collector
 * lives in a sibling form, so the editor passes the strategy config down as
 * context; the field key is the strategy's own `streamId`.
 */
export function readSelectedStreamId(
  strategyConfig: Record<string, unknown>,
): string | undefined {
  const streamId = strategyConfig.streamId;
  return typeof streamId === "string" && streamId.length > 0
    ? streamId
    : undefined;
}

/**
 * Read the `metricName` chosen in the SAME collector form (the `metric-window`
 * collector's own top-level field). The label-key/value resolvers read it from
 * the `formValues` the editor hands them.
 */
export function readCollectorMetricName(
  formValues: Record<string, unknown>,
): string | undefined {
  const metricName = formValues.metricName;
  return typeof metricName === "string" && metricName.length > 0
    ? metricName
    : undefined;
}

/**
 * Read the `denominatorMetricName` chosen in the SAME collector form (a ratio
 * check's denominator). The denominator label-key/value resolvers read it so
 * their filter rows list the DENOMINATOR metric's labels, not the numerator's.
 */
export function readDenominatorMetricName(
  formValues: Record<string, unknown>,
): string | undefined {
  const metricName = formValues.denominatorMetricName;
  return typeof metricName === "string" && metricName.length > 0
    ? metricName
    : undefined;
}

/**
 * Read a `labelFilters` ROW's own `key`. The label-VALUE resolver needs the key
 * of the array item it belongs to, which requires the DynamicForm row-scoped
 * formValues capability (an array item's resolver sees its own row's siblings
 * merged over the whole-form values). Returns undefined until a key is chosen.
 */
export function readRowLabelKey(
  formValues: Record<string, unknown>,
): string | undefined {
  const key = formValues.key;
  return typeof key === "string" && key.length > 0 ? key : undefined;
}

/**
 * Build the metric-stream editor dropdown resolvers from the health-check
 * editor's generic context. Contributed to `OptionsResolverSlot`;
 * see `metricstream-common`'s resolver-name constants for the annotation contract.
 *
 * - `metricstreamStreamId` lists every stream the caller can pick
 *   (`listStreamsForPicker` is `type-scoped`, so a team-scoped stream manager
 *   gets options without the global rule).
 * - `metricstreamMetricName` lists the metric names of the stream chosen in the
 *   strategy form (searchable dropdown); `[]` until a stream is selected.
 * - `metricstreamLabelKey` lists the DISTINCT label keys of the metric chosen in
 *   the SAME collector form; `[]` until a metric is selected.
 * - `metricstreamLabelValue` lists the DISTINCT values for the metric AND the
 *   filter row's own `key`. It reads `metricName` from the collector form and
 *   `key` from ITS ROW (row-scoped formValues); `[]` until both are chosen.
 * - `metricstreamDenominatorLabelKey` / `metricstreamDenominatorLabelValue` are
 *   the same pickers for a ratio check's `denominatorLabelFilters`, keyed on
 *   `denominatorMetricName`. (The denominator metric picker reuses
 *   `metricstreamMetricName`: it only depends on the stream.)
 */
export function buildMetricstreamOptionsResolvers({
  rpcApi,
  strategyConfig,
}: ConfigOptionsResolverContext): Record<string, OptionsResolver> {
  const client = rpcApi.forPlugin(MetricstreamApi);

  const metricNameResolver: OptionsResolver = async () => {
    const streamId = readSelectedStreamId(strategyConfig);
    if (!streamId) return [];
    const { names } = await client.listMetricNames({
      streamId,
      limit: PICKER_LIMIT,
    });
    return names.map((metric) => metricNameToOption(metric));
  };

  const labelKeyResolverFor =
    (readMetricName: (formValues: Record<string, unknown>) => string | undefined): OptionsResolver =>
    async (formValues) => {
      const streamId = readSelectedStreamId(strategyConfig);
      const metricName = readMetricName(formValues);
      if (!streamId || !metricName) return [];
      const { keys } = await client.listLabelKeys({
        streamId,
        metricName,
        limit: PICKER_LIMIT,
      });
      return keys.map((key) => stringToOption(key));
    };

  const labelValueResolverFor =
    (readMetricName: (formValues: Record<string, unknown>) => string | undefined): OptionsResolver =>
    async (formValues) => {
      const streamId = readSelectedStreamId(strategyConfig);
      const metricName = readMetricName(formValues);
      const key = readRowLabelKey(formValues);
      if (!streamId || !metricName || !key) return [];
      const { values } = await client.listLabelValues({
        streamId,
        metricName,
        key,
        limit: PICKER_LIMIT,
      });
      return values.map((value) => stringToOption(value));
    };

  return {
    [METRICSTREAM_METRIC_NAME_OPTIONS_RESOLVER.id]: metricNameResolver,
    [METRICSTREAM_LABEL_KEY_OPTIONS_RESOLVER.id]: labelKeyResolverFor(
      readCollectorMetricName,
    ),
    [METRICSTREAM_LABEL_VALUE_OPTIONS_RESOLVER.id]: labelValueResolverFor(
      readCollectorMetricName,
    ),
    [METRICSTREAM_DENOMINATOR_LABEL_KEY_OPTIONS_RESOLVER.id]: labelKeyResolverFor(
      readDenominatorMetricName,
    ),
    [METRICSTREAM_DENOMINATOR_LABEL_VALUE_OPTIONS_RESOLVER.id]:
      labelValueResolverFor(readDenominatorMetricName),
  };
}

/**
 * The metric-stream options lists as `OptionsResolverSlot` contributions. The health
 * check editor supplies the strategy config as form host values.
 */
export function metricstreamOptionsResolverExtensions(): OptionsResolverMetadata[] {
  return [METRICSTREAM_METRIC_NAME_OPTIONS_RESOLVER, METRICSTREAM_LABEL_KEY_OPTIONS_RESOLVER, METRICSTREAM_LABEL_VALUE_OPTIONS_RESOLVER, METRICSTREAM_DENOMINATOR_LABEL_KEY_OPTIONS_RESOLVER, METRICSTREAM_DENOMINATOR_LABEL_VALUE_OPTIONS_RESOLVER].map((ref) =>
    defineOptionsResolverExtension({
      resolver: ref,
      resolve: async ({ formValues, hostValues, rpcApi }) => {
        const resolve = buildMetricstreamOptionsResolvers({ rpcApi, strategyConfig: hostValues })[ref.id];
        return resolve
          ? normalizeOptionsResult({ result: await resolve({ ...formValues }) })
          : { items: [] };
      },
    }),
  );
}
