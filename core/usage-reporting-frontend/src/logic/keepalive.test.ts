import { describe, expect, it } from "bun:test";
import { createKeepaliveSender, flushPending, type PluginFetch } from "./keepalive";
import { UiEventBatcher } from "./ui-events";

type Call = { path: string; init: RequestInit | undefined };

function recordingFetch() {
  const calls: Call[] = [];
  const pluginFetch: PluginFetch = async (path, init) => {
    calls.push({ path, init });
    return new Response(JSON.stringify({ json: { accepted: true } }), {
      headers: { "content-type": "application/json" },
    });
  };
  return { calls, pluginFetch };
}

describe("createKeepaliveSender", () => {
  it("POSTs the oRPC JSON body to the procedure path with keepalive", async () => {
    const { calls, pluginFetch } = recordingFetch();
    const send = createKeepaliveSender({
      pluginId: "usage-reporting",
      procedure: "recordUiEvents",
      pluginFetch,
    });
    send({ routeViews: [{ routeId: "home", count: 2 }], legacyRedirects: 0 });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call?.path).toBe("/recordUiEvents");
    expect(call?.init?.method).toBe("POST");
    expect(call?.init?.keepalive).toBe(true);
    expect(new Headers(call?.init?.headers).get("content-type")).toContain(
      "application/json",
    );
    expect(JSON.parse(String(call?.init?.body))).toEqual({
      json: { routeViews: [{ routeId: "home", count: 2 }], legacyRedirects: 0 },
    });
  });

  it("addresses the other procedure too", async () => {
    const { calls, pluginFetch } = recordingFetch();
    createKeepaliveSender({
      pluginId: "usage-reporting",
      procedure: "recordClientErrors",
      pluginFetch,
    })({ errors: [] });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(calls[0]?.path).toBe("/recordClientErrors");
  });

  it("never throws or rejects when the request fails", async () => {
    const send = createKeepaliveSender({
      pluginId: "usage-reporting",
      procedure: "recordUiEvents",
      pluginFetch: async () => {
        throw new Error("network down");
      },
    });
    expect(() => send({})).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
});

describe("flushPending", () => {
  it("sends the pending batch once however many events ask for a flush", () => {
    const batcher = new UiEventBatcher();
    batcher.recordNavigation({ routeId: "catalog.systems", pathname: "/systems", source: "sidebar" });
    const sent: unknown[] = [];
    const flush = () =>
      flushPending({ drain: () => batcher.drain(), send: (batch) => sent.push(batch) });

    // visibilitychange, pagehide and the unmount cleanup all fire.
    expect(flush()).toBe(1);
    expect(flush()).toBe(0);
    expect(flush()).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it("sends nothing when nothing is pending", () => {
    const sent: unknown[] = [];
    expect(
      flushPending({ drain: () => undefined, send: (batch) => sent.push(batch) }),
    ).toBe(0);
    expect(sent).toEqual([]);
  });

  it("keeps draining capped batches, up to the limit", () => {
    let remaining = 5;
    const sent: number[] = [];
    const sentCount = flushPending({
      drain: () => (remaining > 0 ? remaining-- : undefined),
      send: (batch) => sent.push(batch),
      maxBatches: 3,
    });
    expect(sentCount).toBe(3);
    expect(remaining).toBe(2);
  });
});
