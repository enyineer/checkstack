import { describe, expect, it } from "bun:test";
import { createFakeRateLimiter, createMockLogger } from "@checkstack/test-utils-backend";
import {
  PING_COALESCE_WINDOW_MS,
  PING_LIMIT_PER_ENDPOINT_PER_MINUTE,
  PING_LIMIT_PER_IP_PER_MINUTE,
  createPingHandler,
  resolveFinishStatus,
  shouldCoalesce,
} from "./ping-handler";
import { endpointRow, createFakeRecorder, createFakePingStore, pushConfig } from "./test-support";
import { mintPushToken } from "./token";

const T0 = new Date("2025-01-01T10:00:00Z");

function setup({
  config = pushConfig(),
  rowOverrides = {},
}: {
  config?: ReturnType<typeof pushConfig>;
  rowOverrides?: Parameters<typeof endpointRow>[0];
} = {}) {
  const { token } = mintPushToken();
  const clock = { now: T0 };
  const store = createFakePingStore({ token, row: endpointRow(rowOverrides), clock });
  const recorder = createFakeRecorder({ config });
  const rateLimiter = createFakeRateLimiter({ now: () => clock.now.getTime() });
  const handler = createPingHandler({
    store,
    recorder,
    rateLimiter,
    logger: createMockLogger() as never,
    trustedProxyHops: undefined,
  });
  const call = (path: string, init?: RequestInit) =>
    handler(new Request(`http://checkstack.test${path}`, { headers: { "x-forwarded-for": "10.0.0.1" }, ...init }));
  return { token, clock, store, recorder, rateLimiter, handler, call };
}

describe("a valid ping", () => {
  it("records a healthy observation and sets the next deadline", async () => {
    const { token, call, recorder, store } = setup();
    const response = await call(`/api/push/${token}`);
    expect(response.status).toBe(200);
    expect(recorder.observed).toHaveLength(1);
    expect(recorder.observed[0]!.observation.status).toBe("ok");
    // 60 minutes + 5 minutes grace after the ping.
    expect(store.row.nextDeadline).toEqual(new Date("2025-01-01T11:05:00Z"));
    expect(store.row.lastPingStatus).toBe("ok");
  });

  it("accepts POST and a bearer token, with the same effect", async () => {
    const { token, call, recorder } = setup();
    const response = await call("/api/push", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "x-forwarded-for": "10.0.0.2" },
    });
    expect(response.status).toBe(200);
    expect(recorder.observed).toHaveLength(1);
  });

  it("a /fail ping is a failed OBSERVATION with its message, not an error", async () => {
    const { token, call, recorder, store } = setup();
    const response = await call(`/api/push/${token}/fail?msg=disk%20full`);
    expect(response.status).toBe(200);
    const [observed] = recorder.observed;
    expect(observed!.observation.status).toBe("fail");
    expect(observed!.observation.message).toBe("disk full");
    expect(store.row.lastPingStatus).toBe("fail");
    // A failure still moves the clock: the job did call in.
    expect(store.row.nextDeadline).toEqual(new Date("2025-01-01T11:05:00Z"));
  });

  it("an exit code in the path decides ok or fail", async () => {
    const { token, call, recorder, clock } = setup();
    await call(`/api/push/${token}/0`);
    clock.now = new Date(T0.getTime() + 60_000);
    await call(`/api/push/${token}/2`);
    expect(recorder.observed.map((o) => [o.observation.status, o.observation.exitCode])).toEqual([
      ["ok", 0],
      ["fail", 2],
    ]);
  });

  it("reads status, duration and a JSON payload from a POST body", async () => {
    const { token, call, recorder } = setup();
    await call(`/api/push/${token}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.0.0.1" },
      body: JSON.stringify({ durationMs: 1234, payload: { rows: 7 }, message: "done" }),
    });
    const [observed] = recorder.observed;
    expect(observed!.observation.durationMs).toBe(1234);
    expect(observed!.observation.payload).toBe('{"rows":7}');
    expect(observed!.observation.message).toBe("done");
  });

  it("answers 400 for a body it cannot read", async () => {
    const { token, call, recorder } = setup();
    const response = await call(`/api/push/${token}?status=maybe`);
    expect(response.status).toBe(400);
    expect(recorder.observed).toHaveLength(0);
  });

  it("answers 413 for an oversized body", async () => {
    const { token, call, recorder } = setup();
    const response = await call(`/api/push/${token}`, {
      method: "POST",
      headers: { "content-type": "text/plain", "x-forwarded-for": "10.0.0.1" },
      body: "x".repeat(70 * 1024),
    });
    expect(response.status).toBe(413);
    expect(recorder.observed).toHaveLength(0);
  });

  it("answers 405 for a method that is not GET, POST or HEAD", async () => {
    const { token, call } = setup();
    const response = await call(`/api/push/${token}`, { method: "DELETE" });
    expect(response.status).toBe(405);
  });
});

describe("start pings", () => {
  it("measure the run time and clear on the finish ping", async () => {
    const { token, call, clock, recorder, store } = setup({
      config: pushConfig({ expectStartPing: true, maxRunSeconds: 600 }),
    });
    await call(`/api/push/${token}/start`);
    expect(store.row.lastStartAt).toEqual(T0);
    // While running, the deadline is the longest run, not the next window.
    expect(store.row.nextDeadline).toEqual(new Date("2025-01-01T10:10:00Z"));

    clock.now = new Date("2025-01-01T10:03:30Z");
    await call(`/api/push/${token}`);
    expect(recorder.observed[0]!.observation.durationMs).toBe(210_000);
    expect(store.row.lastStartAt).toBeNull();
    expect(store.row.nextDeadline).toEqual(new Date("2025-01-01T11:08:30Z"));
  });

  it("never push out the deadline of a run that did not finish", async () => {
    const { token, call, clock, store } = setup({
      config: pushConfig({ everyMinutes: 5, expectStartPing: true, maxRunSeconds: 3600 }),
    });
    // Every run crashes after its start call.
    for (let minute = 0; minute < 60; minute += 5) {
      clock.now = new Date(T0.getTime() + minute * 60_000);
      await call(`/api/push/${token}/start`);
    }
    expect(store.row.nextDeadline).toEqual(new Date("2025-01-01T11:00:00Z"));
    // A run that does finish is measured from its own start.
    expect(store.row.lastStartAt).toEqual(new Date("2025-01-01T10:55:00Z"));
  });

  it("do not move the deadline when the check does not expect them", async () => {
    const { token, call, store } = setup({
      rowOverrides: { nextDeadline: new Date("2025-01-01T10:30:00Z") },
    });
    await call(`/api/push/${token}/start`);
    expect(store.row.lastStartAt).toEqual(T0);
    expect(store.row.nextDeadline).toEqual(new Date("2025-01-01T10:30:00Z"));
  });
});

describe("uniform 404", () => {
  const expectUniform = async (responses: Response[]) => {
    const bodies = await Promise.all(responses.map((r) => r.text()));
    for (const response of responses) expect(response.status).toBe(404);
    expect(new Set(bodies).size).toBe(1);
  };

  it("an unknown token, a malformed path, a bad bearer and a missing token look identical", async () => {
    const { token, call } = setup();
    const other = mintPushToken().token;
    await expectUniform([
      await call(`/api/push/${other}`),
      await call(`/api/push/${other}/start`),
      await call("/api/push/not-a-token"),
      await call(`/api/push/${token}/bogus`),
      await call("/api/push"),
      await call("/api/push", { headers: { authorization: `Bearer ${other}`, "x-forwarded-for": "10.0.0.1" } }),
    ]);
  });

  it("a paused check is indistinguishable from an unknown token", async () => {
    const { token, call, recorder } = setup();
    const unknown = await call(`/api/push/${mintPushToken().token}`);
    recorder.state = { kind: "inactive", reason: "paused", strategyId: "x", config: {}, collectors: [] };
    const paused = await call(`/api/push/${token}`);
    await expectUniform([unknown, paused]);
    expect(recorder.observed).toHaveLength(0);
  });

  it("a removed assignment is indistinguishable too, and records nothing", async () => {
    const { token, call, recorder } = setup();
    recorder.state = { kind: "unassigned" };
    const response = await call(`/api/push/${token}`);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not Found" });
    expect(recorder.observed).toHaveLength(0);
  });

  it("looks a token up by its hash only, never the token itself", async () => {
    const { token, call, store } = setup();
    await call(`/api/push/${token}`);
    expect(store.lookups).toHaveLength(1);
    expect(store.lookups[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(store.lookups[0]).not.toContain(token);
  });

  it("does not touch the store for a malformed token (no query for garbage)", async () => {
    const { call, store } = setup();
    await call("/api/push/short");
    await call("/api/push");
    expect(store.lookups).toHaveLength(0);
  });
});

describe("rate limits", () => {
  it("limits per IP before any token lookup and answers 429 with Retry-After", async () => {
    const { call, store } = setup();
    const bad = mintPushToken().token;
    let last: Response | undefined;
    for (let i = 0; i <= PING_LIMIT_PER_IP_PER_MINUTE; i++) {
      last = await call(`/api/push/${bad}`);
    }
    expect(last!.status).toBe(429);
    expect(Number(last!.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    // The refused request never reached the token lookup.
    expect(store.lookups).toHaveLength(PING_LIMIT_PER_IP_PER_MINUTE);
  });

  it("limits per endpoint across different IPs", async () => {
    const { token, handler, clock } = setup();
    let last: Response | undefined;
    for (let i = 0; i <= PING_LIMIT_PER_ENDPOINT_PER_MINUTE; i++) {
      // Different status each time so coalescing is not what stops it.
      clock.now = new Date(T0.getTime() + i * 1);
      last = await handler(
        new Request(`http://checkstack.test/api/push/${token}/${i % 2 === 0 ? "fail" : "start"}`, {
          headers: { "x-forwarded-for": `10.1.0.${i}` },
        }),
      );
    }
    expect(last!.status).toBe(429);
  });

  it("windows reset", async () => {
    const { token, call, clock } = setup();
    for (let i = 0; i < PING_LIMIT_PER_ENDPOINT_PER_MINUTE; i++) await call(`/api/push/${token}/start`);
    expect((await call(`/api/push/${token}/start`)).status).toBe(429);
    clock.now = new Date(T0.getTime() + 61_000);
    expect((await call(`/api/push/${token}/start`)).status).toBe(200);
  });
});

describe("coalescing", () => {
  it("shouldCoalesce: same status inside the window only", () => {
    const base = {
      lastPingAt: T0,
      lastPingStatus: "ok",
      hasStartedRun: false,
      status: "ok" as const,
    };
    expect(shouldCoalesce({ ...base, now: new Date(T0.getTime() + 1000) })).toBe(true);
    expect(shouldCoalesce({ ...base, now: new Date(T0.getTime() + PING_COALESCE_WINDOW_MS) })).toBe(false);
    expect(shouldCoalesce({ ...base, status: "fail", now: new Date(T0.getTime() + 1000) })).toBe(false);
    expect(shouldCoalesce({ ...base, hasStartedRun: true, now: new Date(T0.getTime() + 1000) })).toBe(false);
    expect(shouldCoalesce({ ...base, lastPingAt: null, now: T0 })).toBe(false);
  });

  it("a burst of identical pings records ONE run, answering OK to all", async () => {
    const { token, call, recorder, clock } = setup();
    for (let i = 0; i < 5; i++) {
      clock.now = new Date(T0.getTime() + i * 500);
      expect((await call(`/api/push/${token}`)).status).toBe(200);
    }
    expect(recorder.observed).toHaveLength(1);
  });

  it("a fail right after an ok is never hidden by coalescing", async () => {
    const { token, call, recorder, clock } = setup();
    await call(`/api/push/${token}`);
    clock.now = new Date(T0.getTime() + 1000);
    await call(`/api/push/${token}/fail`);
    expect(recorder.observed.map((o) => o.observation.status)).toEqual(["ok", "fail"]);
  });

  it("a ping after the window records again", async () => {
    const { token, call, recorder, clock } = setup();
    await call(`/api/push/${token}`);
    clock.now = new Date(T0.getTime() + PING_COALESCE_WINDOW_MS + 1);
    await call(`/api/push/${token}`);
    expect(recorder.observed).toHaveLength(2);
  });
});

describe("resolveFinishStatus", () => {
  it("fails on /fail, status=fail or a non-zero exit code", () => {
    expect(resolveFinishStatus({ action: { kind: "ok" }, fields: {} }).status).toBe("ok");
    expect(resolveFinishStatus({ action: { kind: "fail" }, fields: {} }).status).toBe("fail");
    expect(resolveFinishStatus({ action: { kind: "ok" }, fields: { status: "fail" } }).status).toBe("fail");
    expect(resolveFinishStatus({ action: { kind: "ok" }, fields: { exitCode: 1 } }).status).toBe("fail");
    expect(resolveFinishStatus({ action: { kind: "exit", exitCode: 0 }, fields: {} }).status).toBe("ok");
    expect(resolveFinishStatus({ action: { kind: "exit", exitCode: 9 }, fields: {} })).toEqual({
      status: "fail",
      exitCode: 9,
    });
  });
});

describe("retrying a ping", () => {
  it("a retry after a failed state write records the run ONCE", async () => {
    const { token, call, recorder, store } = setup();
    const original = store.applyFinish;
    let failures = 1;
    store.applyFinish = async (args) => {
      if (failures-- > 0) throw new Error("state write failed");
      return original(args);
    };
    expect((await call(`/api/push/${token}`)).status).toBe(500);
    // The job retries the same logical ping.
    expect((await call(`/api/push/${token}`)).status).toBe(200);
    expect(recorder.observed).toHaveLength(1);
    expect(store.row.lastPingStatus).toBe("ok");
  });

  it("the next genuine ping is a new run", async () => {
    const { token, call, recorder, clock } = setup();
    await call(`/api/push/${token}`);
    clock.now = new Date(T0.getTime() + 3_600_000);
    await call(`/api/push/${token}`);
    expect(recorder.observed).toHaveLength(2);
  });

  it("a caller-supplied Idempotency-Key makes any retry record once", async () => {
    const { token, handler, recorder, clock } = setup();
    const send = () =>
      handler(
        new Request(`http://checkstack.test/api/push/${token}`, {
          headers: { "x-forwarded-for": "10.0.0.1", "idempotency-key": "run-42" },
        }),
      );
    await send();
    clock.now = new Date(T0.getTime() + 3_600_000);
    await send();
    expect(recorder.observed).toHaveLength(1);
  });
});
