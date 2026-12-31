import { describe, expect, it } from "bun:test";
import { auditConfigBounds } from "@checkstack/backend-api";
import { CloseCollector } from "./close-collector";
import { ConnectionCollector } from "./connection-collector";
import { MessageCollector } from "./message-collector";
import { WebSocketHealthCheckStrategy } from "./strategy";

describe("WebSocket strategy guards", () => {
  it("rejects header values with a line break (header injection)", async () => {
    await expect(
      new WebSocketHealthCheckStrategy().createClient({
        config: { url: "ws://127.0.0.1:1/", headers: [{ name: "X-A", value: "a\r\nX-Evil: 1" }] },
      }),
    ).rejects.toThrow(/line break/);
  });

  it("rejects an empty rendered URL and an invalid one", async () => {
    await expect(new WebSocketHealthCheckStrategy().createClient({ config: { url: " " } })).rejects.toThrow(/Rendered URL is empty/);
    await expect(new WebSocketHealthCheckStrategy().createClient({ config: { url: "not a url" } })).rejects.toThrow(/Not a valid URL/);
  });
});

describe("WebSocket collectors", () => {
  it("a dropped connection while sending is a collector error", async () => {
    const out = await new MessageCollector().execute({
      config: { send: "x", waitMs: 100 },
      client: { exec: async () => { throw new Error("socket closed"); } },
      pluginId: "x",
    });
    expect(out.error).toContain("socket closed");
    expect(out.result.received).toBe(false);
  });

  it("aggregates the reply rate and time to first message", () => {
    const collector = new MessageCollector();
    const first = collector.mergeResult({ existing: undefined, run: { status: "healthy", metadata: { received: true, firstMessageMs: 10 } } });
    const second = collector.mergeResult({ existing: first, run: { status: "unhealthy", metadata: { received: false } } });
    expect(second.receivedRate.rate).toBe(50);
    expect(second.avgFirstMessageMs.avg).toBe(10);
  });
});

describe("WebSocket config bounds", () => {
  for (const [role, schema] of Object.entries({
    strategy: new WebSocketHealthCheckStrategy().config.schema,
    connection: new ConnectionCollector().config.schema,
    message: new MessageCollector().config.schema,
    close: new CloseCollector().config.schema,
  })) {
    it(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }
});
