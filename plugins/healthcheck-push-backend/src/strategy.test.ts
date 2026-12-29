import { describe, expect, it } from "bun:test";
import { evaluateAssertionSet } from "@checkstack/common";
import {
  isPushStrategy,
  strategyExecution,
} from "@checkstack/healthcheck-backend-api";
import { pushConfigSchema } from "./config";
import { PingCollector, pingResultContract } from "./ping-collector";
import { PushHealthCheckStrategy } from "./strategy";
import { pushObservationSchema, type PushObservation } from "./observation";

const strategy = new PushHealthCheckStrategy({ loadLast: async () => undefined });
const collector = new PingCollector();

const observation = (overrides: Partial<PushObservation> = {}): PushObservation => ({
  status: "ok",
  receivedAt: "2025-01-01T10:00:00.000Z",
  ...overrides,
});

async function collect(overrides: Partial<PushObservation> = {}) {
  const { client } = strategy.createObservationClient(observation(overrides));
  return collector.execute({ config: {}, client, pluginId: "healthcheck-push.push" });
}

describe("the push strategy", () => {
  it("is Down on the first failed or missed run unless the check says otherwise", () => {
    expect(strategy.defaultStateThresholds).toEqual({
      mode: "consecutive",
      degraded: { minFailureCount: 1 },
      unhealthy: { minFailureCount: 1 },
    });
  });

  it("declares execution push, so the platform never probes it or puts it on a satellite", () => {
    expect(strategyExecution({ strategy })).toBe("push");
    expect(isPushStrategy({ strategy })).toBe(true);
  });

  it("has no connection to open: createClient fails clearly instead of probing", async () => {
    await expect(strategy.createClient({ config: {} })).rejects.toThrow("Nothing to connect to");
  });

  it("offers a template that starts with the ping collector", () => {
    expect(strategy.templates?.[0]?.collectors).toEqual([{ collectorId: "healthcheck-push.ping" }]);
  });
});

describe("the ping collector (transport failure vs assertable metric)", () => {
  it("an ok ping is a successful collection exposing its metrics", async () => {
    const outcome = await collect({ exitCode: 0, durationMs: 1500, message: "done", payload: '{"rows":3}' });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result).toMatchObject({
      status: "ok",
      ok: true,
      exitCode: 0,
      durationMs: 1500,
      message: "done",
      payload: '{"rows":3}',
    });
  });

  it("a FAIL ping is a successful collection with status fail: a metric, not a transport error", async () => {
    const outcome = await collect({ status: "fail", exitCode: 2, message: "disk full" });
    // The probe completed: the job reported. `error` is reserved for "could not complete".
    expect(outcome.error).toBeUndefined();
    expect(outcome.result).toMatchObject({ status: "fail", ok: false, exitCode: 2, message: "disk full" });
  });

  it("the default rule turns a fail ping unhealthy and keeps an ok ping healthy", async () => {
    const defaults = pingResultContract.defaults;
    expect(defaults).toHaveLength(1);
    const failing = evaluateAssertionSet({
      set: defaults,
      result: (await collect({ status: "fail" })).result,
    });
    expect(failing.verdict).toBe("unhealthy");
    const passing = evaluateAssertionSet({
      set: defaults,
      result: (await collect({ status: "ok" })).result,
    });
    expect(passing.verdict).toBe("healthy");
  });

  it("a user rule on exit code, duration or the JSON payload evaluates against the metrics", async () => {
    const result = (await collect({ exitCode: 0, durationMs: 90_000, payload: '{"rows":0}' })).result;
    const verdictOf = (rule: Record<string, unknown>) =>
      evaluateAssertionSet({
        set: [
          { id: "r1", severity: "unhealthy", ...rule } as never,
        ],
        result,
      }).verdict;
    expect(verdictOf({ field: "durationMs", operator: "lessThan", value: 60_000 })).toBe("unhealthy");
    expect(verdictOf({ field: "durationMs", operator: "lessThan", value: 120_000 })).toBe("healthy");
    expect(verdictOf({ field: "payload", jsonPath: "$.rows", operator: "greaterThan", value: 0 })).toBe("unhealthy");
  });

  it("aggregates the success rate and duration", async () => {
    const ok = (await collect({ durationMs: 1000 })).result;
    const failed = (await collect({ status: "fail", durationMs: 3000 })).result;
    const first = collector.mergeResult({ existing: undefined, run: { status: "healthy", metadata: ok } });
    const second = collector.mergeResult({ existing: first, run: { status: "unhealthy", metadata: failed } });
    expect(second.successRate).toMatchObject({ rate: 50 });
    expect(second.maxDurationMs).toMatchObject({ max: 3000 });
  });
});

describe("the observation client", () => {
  it("rejects a malformed observation (a stored row of an unknown shape never runs)", () => {
    expect(() => strategy.createObservationClient({ status: "weird" })).toThrow();
    expect(pushObservationSchema.safeParse({ status: "ok", receivedAt: "x" }).success).toBe(true);
  });
});

describe("the push config", () => {
  const parse = (config: Record<string, unknown>) => pushConfigSchema.safeParse(config);

  it("defaults to an interval of 60 minutes with a 5 minute grace period", () => {
    const result = parse({});
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({
      schedule: "interval",
      everyMinutes: 60,
      graceSeconds: 300,
      expectStartPing: false,
    });
  });

  it("requires a valid cron expression and time zone for a cron schedule", () => {
    expect(parse({ schedule: "cron" }).success).toBe(false);
    expect(parse({ schedule: "cron", cron: "0 2 * * *", timezone: "Europe/Berlin" }).success).toBe(true);
    expect(parse({ schedule: "cron", cron: "0 0 2 * * *", timezone: "UTC" }).success).toBe(false);
    expect(parse({ schedule: "cron", cron: "0 2 * * *", timezone: "Nowhere/Land" }).success).toBe(false);
    // An interval check never validates the cron fields.
    expect(parse({ schedule: "interval", cron: "garbage" }).success).toBe(true);
  });

  it("bounds the interval, grace period and run time", () => {
    expect(parse({ everyMinutes: 0 }).success).toBe(false);
    expect(parse({ everyMinutes: 60 * 24 * 31 }).success).toBe(false);
    expect(parse({ graceSeconds: -1 }).success).toBe(false);
    expect(parse({ maxRunSeconds: 0 }).success).toBe(false);
  });
});
