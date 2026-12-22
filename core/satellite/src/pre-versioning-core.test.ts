import { afterEach, describe, expect, it } from "bun:test";
import { SATELLITE_PROTOCOL_VERSION } from "@checkstack/satellite-common";
import { SatelliteClient } from "./satellite-client";

/** A core that speaks the raw wire protocol; `protocolVersion` absent = 0.x. */
function startCore({ protocolVersion }: { protocolVersion?: number }) {
  const received: Record<string, unknown>[] = [];
  const server = Bun.serve({
    port: 0,
    fetch: (request, self) =>
      self.upgrade(request) ? undefined : new Response("upgrade required", { status: 426 }),
    websocket: {
      message: (ws, raw) => {
        const message = JSON.parse(String(raw)) as Record<string, unknown>;
        received.push(message);
        if (message.type !== "authenticate") return;
        ws.send(
          JSON.stringify({
            type: "authenticated",
            satelliteId: "sat-1",
            assignments: [],
            ...(protocolVersion === undefined ? {} : { protocolVersion }),
          }),
        );
        ws.send(
          JSON.stringify({
            type: "capability_config",
            kind: protocolVersion === undefined ? "telemetry-pull" : "telemetry.pull",
            payload: { sources: [] },
          }),
        );
      },
    },
  });
  return { received, url: `http://localhost:${server.port}`, stop: () => server.stop(true) };
}

let stop: (() => void | Promise<void>) | undefined;
afterEach(async () => {
  await stop?.();
});

async function exchange(args: { protocolVersion?: number }) {
  const core = startCore(args);
  const configs: string[] = [];
  const client = new SatelliteClient({
    coreUrl: core.url,
    clientId: "sat-1",
    token: "csat_x",
    version: "1.0.0",
    onAssignments: () => {},
    onCapabilityConfig: ({ kind }) => {
      configs.push(kind);
      client.sendTelemetry({
        type: "telemetry_batch",
        batchId: "b1",
        kind: "logstream.forward",
        payload: [],
      });
    },
  });
  stop = async () => {
    client.disconnect();
    await core.stop();
  };
  await client.connect();
  for (let i = 0; i < 100 && !core.received.some((m) => m.type === "telemetry_batch"); i++) {
    await Bun.sleep(20);
  }
  return { configs, batch: core.received.find((m) => m.type === "telemetry_batch") };
}

describe("a satellite updated before its core", () => {
  it("speaks the capability kinds of a core released before 1.0", async () => {
    const { configs, batch } = await exchange({});
    expect(configs).toEqual(["telemetry.pull"]);
    expect(batch?.kind).toBe("logstream");
  });

  it("speaks the current kinds to a current core", async () => {
    const { configs, batch } = await exchange({ protocolVersion: SATELLITE_PROTOCOL_VERSION });
    expect(configs).toEqual(["telemetry.pull"]);
    expect(batch?.kind).toBe("logstream.forward");
  });
});
