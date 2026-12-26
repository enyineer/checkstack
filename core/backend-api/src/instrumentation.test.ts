import { describe, it, expect } from "bun:test";
import { metrics, type Meter } from "@opentelemetry/api";
import {
  platformMeterOf,
  dbTransactionsCounter,
  dbQueriesCounter,
  dbQueryDurationHistogram,
  dbTransactionDurationHistogram,
} from "./instrumentation";

/**
 * Without a registered MeterProvider these are OTel no-op instruments, so the
 * contract to pin at the unit level is: each accessor is memoized (one lookup
 * per metric, not a fresh `getMeter().createX` on every hot-path call), and
 * recording is safe (never throws) so the call sites can record
 * unconditionally. Distinctness-by-name only holds once a real provider is
 * registered (the no-op meter returns a single shared no-op instrument per
 * instrument kind) and is covered end-to-end by the Prometheus smoke test.
 */
describe("platform instrumentation accessors", () => {
  it("memoize each instrument (same instance across calls)", () => {
    expect(dbTransactionsCounter()).toBe(dbTransactionsCounter());
    expect(dbQueriesCounter()).toBe(dbQueriesCounter());
    expect(dbQueryDurationHistogram()).toBe(dbQueryDurationHistogram());
    expect(dbTransactionDurationHistogram()).toBe(
      dbTransactionDurationHistogram(),
    );
  });

  it("record without throwing when no provider is registered (no-op path)", () => {
    expect(() => {
      dbTransactionsCounter().add({ value: 1, attributes: { schema: "plugin_test" } });
      dbQueriesCounter().add({ value: 1, attributes: { schema: "plugin_test" } });
      dbQueryDurationHistogram().record({ value: 12, attributes: {
        schema: "plugin_test",
        operation: "select",
      } });
      dbTransactionDurationHistogram().record({ value: 34, attributes: { schema: "plugin_test" } });
    }).not.toThrow();
  });

  it("hand name, options, value and attributes to OpenTelemetry", () => {
    const log: unknown[] = [];
    const source = {
      ...metrics.getMeter("test"),
      createCounter: (...created: unknown[]) => {
        log.push(created);
        return { add: (...added: unknown[]) => void log.push(added) };
      },
      createHistogram: (...created: unknown[]) => {
        log.push(created);
        return { record: (...recorded: unknown[]) => void log.push(recorded) };
      },
    } as unknown as Meter;
    const meter = platformMeterOf({ meter: source });
    meter.createCounter({ name: "a", unit: "{job}" }).add({ value: 1, attributes: { queue: "q" } });
    meter.createHistogram({ name: "b" }).record({ value: 12 });
    expect(log).toEqual([
      ["a", { unit: "{job}" }],
      [1, { queue: "q" }],
      ["b", {}],
      [12, undefined],
    ]);
  });
});
