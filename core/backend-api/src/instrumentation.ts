import { metrics, type Meter } from "@opentelemetry/api";

/**
 * Platform metric instruments (OpenTelemetry).
 *
 * These are created against the global OTel `MeterProvider`. Until the host
 * registers a real provider (see the SDK bootstrap in `core/backend`), the API
 * hands back NO-OP instruments, so recording a metric is free and the whole
 * layer is inert when metrics are disabled. The host enables it with
 * `CHECKSTACK_METRICS_ENABLED=1`, which registers a provider + Prometheus
 * exporter BEFORE any query runs, so the lazy instruments below bind to the
 * real meter on first use.
 *
 * The scoped-database instruments live here because the scoped-db proxy and
 * `withScopedTransaction` record them; a domain plugin creates its own
 * instruments from {@link getPlatformMeter}. The host owns the SDK, exporter,
 * and the observable gauges that read host-owned state (DB pools, event-loop
 * delay).
 */

/** Values a measurement is grouped by. Keep them few and bounded: never an id. */
export type MetricAttributes = Record<string, string | number | boolean | undefined>;

/** An instrument, as the metrics backend shows it. */
export interface MetricOptions {
  /** `checkstack.<plugin>.<name>`. */
  name: string;
  description?: string;
  /** UCUM unit, e.g. `ms` or `{job}`. */
  unit?: string;
}

/** A value that only goes up, as {@link PlatformMeter.createCounter} returns it. */
export interface MetricCounter {
  add(args: { value: number; attributes?: MetricAttributes }): void;
}

/** A distribution (durations, sizes), as {@link PlatformMeter.createHistogram} returns it. */
export interface MetricHistogram {
  record(args: { value: number; attributes?: MetricAttributes }): void;
}

/** Creates the instruments of a plugin. */
export interface PlatformMeter {
  createCounter(options: MetricOptions): MetricCounter;
  createHistogram(options: MetricOptions): MetricHistogram;
}

const METER_NAME = "@checkstack/platform";

/** @perCopy an instrument handle; OpenTelemetry keeps the instrument itself on globalThis. */
let meter: PlatformMeter | undefined;
function getMeter(): PlatformMeter {
  meter ??= platformMeterOf({ meter: metrics.getMeter(METER_NAME) });
  return meter;
}

/** Our meter over OpenTelemetry's. */
export function platformMeterOf({ meter: source }: { meter: Meter }): PlatformMeter {
  return {
    createCounter: ({ name, ...options }) => {
      const counter = source.createCounter(name, options);
      return { add: ({ value, attributes }) => counter.add(value, attributes) };
    },
    createHistogram: ({ name, ...options }) => {
      const histogram = source.createHistogram(name, options);
      return { record: ({ value, attributes }) => histogram.record(value, attributes) };
    },
  };
}

/**
 * The platform meter, for a plugin that records its own domain metrics
 * (`getPlatformMeter().createCounter({ name: "checkstack.<plugin>.<name>" })`). The
 * instruments are no-ops until the host enables the exporter, so recording is
 * always safe. The scoped-database instruments stay with the host
 * (`@checkstack/backend-api/host`).
 */
export function getPlatformMeter(): PlatformMeter {
  return getMeter();
}

/** @perCopy an instrument handle; OpenTelemetry keeps the instrument itself on globalThis. */
let dbTransactions: MetricCounter | undefined;
/**
 * Scoped-db transactions opened. The scoped-db proxy wraps every standalone
 * query in its own transaction (BEGIN + SET LOCAL + COMMIT); a
 * `withScopedTransaction` batch opens exactly one. So `db.transactions` /
 * `db.queries` reveals how much per-query transaction overhead a workload pays,
 * and how effective batching is. Attribute: `schema` (the plugin schema).
 */
export function dbTransactionsCounter(): MetricCounter {
  dbTransactions ??= getMeter().createCounter({
    name: "checkstack.db.transactions",
    description:
      "Scoped-db transactions opened (one per standalone query, or one per withScopedTransaction batch).",
    unit: "{transaction}",
  });
  return dbTransactions;
}

/** @perCopy an instrument handle; OpenTelemetry keeps the instrument itself on globalThis. */
let dbQueries: MetricCounter | undefined;
/** Scoped-db query-builder executions. Attribute: `schema`. */
export function dbQueriesCounter(): MetricCounter {
  dbQueries ??= getMeter().createCounter({
    name: "checkstack.db.queries",
    description: "Scoped-db query-builder executions (select/insert/update/delete/execute/$count).",
    unit: "{query}",
  });
  return dbQueries;
}

/** @perCopy an instrument handle; OpenTelemetry keeps the instrument itself on globalThis. */
let dbQueryDuration: MetricHistogram | undefined;
/**
 * Wall-clock of a STANDALONE scoped query (its own BEGIN + SET LOCAL + query +
 * COMMIT), measured at the scoped-db proxy seam. Attributes: `schema` (plugin
 * schema) and `operation` (select/insert/update/delete/execute/$count) — both
 * BOUNDED so Prometheus cardinality stays flat. This is the RED-style "how long
 * do queries take, how often" signal; pair it with `pg_stat_statements` for the
 * per-statement drill-down. NEVER attribute raw SQL / parameter values / ids
 * here — that would be unbounded cardinality.
 */
export function dbQueryDurationHistogram(): MetricHistogram {
  dbQueryDuration ??= getMeter().createHistogram({
    name: "checkstack.db.query.duration",
    description:
      "Standalone scoped-db query wall-clock (BEGIN+SET LOCAL+query+COMMIT). Attributes: schema, operation.",
    unit: "ms",
  });
  return dbQueryDuration;
}

/** @perCopy an instrument handle; OpenTelemetry keeps the instrument itself on globalThis. */
let dbTransactionDuration: MetricHistogram | undefined;
/**
 * Wall-clock a `withScopedTransaction` batch holds its connection (BEGIN → SET
 * LOCAL → N queries → COMMIT). Attribute: `schema`. Rising values mean a batch
 * is pinning a pooled connection for long — the thing to watch after the
 * scoped-tx batching optimizations, and a guard against accidentally wrapping
 * slow (non-db) work inside a transaction.
 */
export function dbTransactionDurationHistogram(): MetricHistogram {
  dbTransactionDuration ??= getMeter().createHistogram({
    name: "checkstack.db.transaction.duration",
    description:
        "withScopedTransaction batch wall-clock (connection hold time). Attribute: schema.",
      unit: "ms",
  });
  return dbTransactionDuration;
}
