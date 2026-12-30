import { describe, expect, it } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { createConnectionMirror } from "./connection-mirror";

function world({ broadcastFails = false } = {}) {
  const calls: string[] = [];
  const sink = createConnectionMirror({
    write: async ({ lastEvent }) => {
      calls.push(`write:${lastEvent}`);
    },
    onConnected: async () => {
      calls.push("recovered");
    },
    signalService: {
      broadcast: async ({ payload }) => {
        if (broadcastFails) throw new Error("bus down");
        calls.push(`signal:${JSON.stringify(payload)}`);
      },
    },
    logger: createMockLogger(),
  });
  const mirror = (lastEvent: "connected" | "disconnected") =>
    sink.mirror({
      satelliteId: "sat-1",
      lastEvent,
      lastHeartbeatAt: null,
      connectionId: "c",
    });
  return { calls, mirror };
}

describe("connection mirror", () => {
  it.each(["connected", "disconnected"] as const)(
    "announces the %s edge after it is stored",
    async (lastEvent) => {
      const { calls, mirror } = world();
      await mirror(lastEvent);
      expect(calls.slice(0, 2)).toEqual([
        `write:${lastEvent}`,
        'signal:{"satelliteId":"sat-1"}',
      ]);
    },
  );

  it("still clears the offline problem when the signal cannot be sent", async () => {
    const { calls, mirror } = world({ broadcastFails: true });
    await mirror("connected");
    expect(calls).toEqual(["write:connected", "recovered"]);
  });
});
