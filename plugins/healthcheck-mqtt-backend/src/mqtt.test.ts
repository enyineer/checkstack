import net from "node:net";
import { describe, expect, it } from "bun:test";
import { auditConfigBounds } from "@checkstack/backend-api";
import { openMqttSession } from "./mqtt-session";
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

describe("MQTT connect", () => {
  /** Connect to a local server that treats every connection with `onSocket`. */
  async function connectTo(onSocket: (socket: net.Socket) => void) {
    const server = net.createServer((socket) => {
      socket.on("error", () => {});
      onSocket(socket);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      return await openMqttSession({
        options: {
          ip: "127.0.0.1",
          host: "127.0.0.1",
          port,
          secure: false,
          username: undefined,
          password: undefined,
          allowInsecureAuth: false,
          rejectUnauthorized: true,
          ca: undefined,
          timeoutMs: 60_000,
        },
      });
    } finally {
      server.close();
    }
  }

  it("fails at once when the broker hangs up without an answer", async () => {
    await expect(
      connectTo((socket) => socket.once("data", () => socket.end())),
    ).rejects.toThrow("The broker closed the connection before it answered");
  });

  it("fails at once when the broker resets the connection", async () => {
    await expect(
      connectTo((socket) => socket.once("data", () => socket.resetAndDestroy())),
    ).rejects.toThrow();
  });

  it("keeps a refusal the broker's answer when it hangs up right after it", async () => {
    // CONNACK with return code 5: not authorized.
    const session = await connectTo((socket) =>
      socket.once("data", () => socket.end(Buffer.from([0x20, 0x02, 0x00, 0x05]))),
    );
    expect(session.info).toMatchObject({ accepted: false, refusalCode: 5 });
    await session.close();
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
