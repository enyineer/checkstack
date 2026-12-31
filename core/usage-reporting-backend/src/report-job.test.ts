import { createExternalFetch } from "@checkstack/backend-api/host";
import { describe, expect, it } from "bun:test";

import { runDailyReport, type SendFetch } from "./report-job";
import { createHarness, TEST_NOW } from "./testing/harness";

function setup({ level }: { level?: "off" | "basic" | "usage" | "errors" } = {}) {
  const harness = createHarness();
  const calls: Array<{ url: string; body: string }> = [];
  const respond = (status: number): SendFetch => async (url, init) => {
    calls.push({ url, body: String(init.body) });
    return { ok: status >= 200 && status < 300, status };
  };
  const run = (fetch: SendFetch, overrides: { isSecondaryInstance?: boolean } = {}) =>
    runDailyReport({
      store: harness.store,
      service: harness.service,
      fetch,
      endpoint: "https://usage.example.test/v1/report",
      isSecondaryInstance: overrides.isSecondaryInstance ?? false,
      now: () => TEST_NOW,
    });
  const ready = async () => {
    if (level) await harness.service.setLevel({ level, canDecide: true });
  };
  return { ...harness, calls, respond, run, ready };
}

describe("daily usage report job", () => {
  it("sends nothing when off (undecided) but still prunes old rows", async () => {
    const { run, respond, calls, store } = setup();
    store.counters.set("2026-02-01|f:a.b", 5);
    const result = await run(respond(200));
    expect(result).toEqual({ outcome: "skipped", reason: "off" });
    expect(calls).toHaveLength(0);
    expect(store.counters.size).toBe(0);
  });

  it("sends nothing from a secondary instance", async () => {
    const { run, respond, calls, ready } = setup({ level: "basic" });
    await ready();
    expect(await run(respond(200), { isSecondaryInstance: true })).toEqual({
      outcome: "skipped",
      reason: "secondary-instance",
    });
    expect(calls).toHaveLength(0);
  });

  it("posts yesterday's report once, records ok and deletes the sent counters", async () => {
    const { run, respond, calls, ready, store, service } = setup({ level: "usage" });
    await ready();
    store.counters.set("2026-03-04|f:incident.incidents_opened", 4);
    store.counters.set("2026-03-05|f:incident.incidents_opened", 9);
    const result = await run(respond(200));
    expect(result).toEqual({ outcome: "sent", status: "ok" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://usage.example.test/v1/report");
    const body = JSON.parse(calls[0]?.body ?? "{}");
    expect(body.periodStart).toBe("2026-03-04T00:00:00.000Z");
    expect(body.usage.features["incident.incidents_opened"]).toBe(4);
    // Yesterday's rows are gone, today's survive.
    expect([...store.counters.keys()]).toEqual(["2026-03-05|f:incident.incidents_opened"]);
    const last = await service.getLastReport();
    expect(last.status).toBe("ok");
    expect(last.report?.periodStart).toBe("2026-03-04T00:00:00.000Z");
  });

  it("records an http failure, keeps the counters and reports failed", async () => {
    const { run, respond, ready, store, service } = setup({ level: "usage" });
    await ready();
    store.counters.set("2026-03-04|f:incident.incidents_opened", 4);
    expect(await run(respond(503))).toEqual({ outcome: "failed", status: "http-503" });
    expect(store.counters.size).toBe(1);
    expect((await service.getLastReport()).status).toBe("http-503");
  });

  it("records a network error and a timeout without throwing", async () => {
    const { run, ready, service } = setup({ level: "basic" });
    await ready();
    const network: SendFetch = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await run(network)).toEqual({ outcome: "failed", status: "network-error" });
    const timeout: SendFetch = async () => {
      throw new DOMException("timed out", "TimeoutError");
    };
    expect(await run(timeout)).toEqual({ outcome: "failed", status: "timeout" });
    expect((await service.getLastReport()).status).toBe("timeout");
  });

  it("passes an abort signal so a hung endpoint cannot stall the job", async () => {
    const { run, ready } = setup({ level: "basic" });
    await ready();
    let signal: AbortSignal | null | undefined;
    await run(async (_url, init) => {
      signal = init.signal;
      return { ok: true, status: 200 };
    });
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it("sends the report through the external fetch with no Authorization header", async () => {
    // Regression: the report goes to a PUBLIC endpoint, so it must NOT carry
    // the internal service JWT that `coreServices.fetch` adds. The job is wired
    // to `createExternalFetch`, which adds no Checkstack auth header.
    const { run, ready } = setup({ level: "basic" });
    await ready();
    let headers: Headers | undefined;
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      headers = new Headers(init?.headers);
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    try {
      const result = await run(
        createExternalFetch({
          userAgent: "checkstack-usage-report/test",
          env: {},
        }),
      );
      expect(result).toEqual({ outcome: "sent", status: "ok" });
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(headers?.get("authorization")).toBeNull();
    expect(headers?.get("user-agent")).toBe("checkstack-usage-report/test");
  });
});
