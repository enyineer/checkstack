import { describe, expect, it } from "bun:test";
import { auditConfigBounds } from "@checkstack/backend-api";
import { RetainedCollector } from "./retained-collector";
import { RoundTripCollector } from "./roundtrip-collector";
import { SessionCollector } from "./session-collector";
import { MqttHealthCheckStrategy } from "./strategy";

describe("MQTT strategy guards", () => {
  it("refuses a cloud-metadata address before connecting", async () => {
    await expect(
      new MqttHealthCheckStrategy().createClient({ config: { host: "169.254.169.254" } }),
    ).rejects.toThrow(/denied egress range/);
  });
  it("rejects an empty rendered host", async () => {
    await expect(new MqttHealthCheckStrategy().createClient({ config: { host: " " } })).rejects.toThrow(/Rendered host is empty/);
  });
});

describe("MQTT collectors", () => {
  it("a non-numeric payload has no value; a numeric one does", async () => {
    const run = (payload: string) =>
      new RetainedCollector().execute({
        config: { topic: "t", qos: "1", waitMs: 100 },
        client: { exec: async () => ({ action: "read" as const, read: { subscribed: true, received: true, payload, retained: true, waitedMs: 1 } }) },
        pluginId: "x",
      });
    expect((await run("on")).result.value).toBeUndefined();
    expect((await run(" 3.25 ")).result.value).toBe(3.25);
    expect((await run("")).result.value).toBeUndefined();
  });

  it("the round trip uses a unique topic per run", async () => {
    const topics: string[] = [];
    const client = {
      exec: async (request: { action: string; topic?: string }) => {
        topics.push(request.topic ?? "");
        return { action: "roundtrip" as const, roundTrip: { subscribed: true, delivered: true, roundTripMs: 3 } };
      },
    };
    const collector = new RoundTripCollector();
    await collector.execute({ config: { topic: "p/", qos: "1", waitMs: 100 }, client, pluginId: "x" });
    await collector.execute({ config: { topic: "p/", qos: "1", waitMs: 100 }, client, pluginId: "x" });
    expect(new Set(topics).size).toBe(2);
    expect(topics[0]?.startsWith("p/")).toBe(true);
  });

  it("a dropped connection is a collector error", async () => {
    const out = await new SessionCollector().execute({
      config: {},
      client: { exec: async () => { throw new Error("socket closed"); } },
      pluginId: "x",
    });
    expect(out.error).toContain("socket closed");
  });
});

describe("MQTT config bounds", () => {
  for (const [role, schema] of Object.entries({
    strategy: new MqttHealthCheckStrategy().config.schema,
    session: new SessionCollector().config.schema,
    roundtrip: new RoundTripCollector().config.schema,
    retained: new RetainedCollector().config.schema,
  })) {
    it(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }
});
