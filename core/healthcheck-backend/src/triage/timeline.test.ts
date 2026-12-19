import { describe, expect, it } from "bun:test";
import { createHeartbeatTimelineProvider, heartbeatToTimeline } from "./timeline";

describe("heartbeatToTimeline", () => {
  it("maps run statuses onto the status vocabulary, no data to null", () => {
    expect(
      heartbeatToTimeline({
        buckets: [
          { start: "a", status: "healthy" },
          { start: "b", status: "degraded" },
          { start: "c", status: "unhealthy" },
          { start: "d", status: "no_data" },
        ],
      }),
    ).toEqual([{ status: "up" }, { status: "degraded" }, { status: "down" }, { status: null }]);
  });
});

describe("createHeartbeatTimelineProvider", () => {
  it("passes the window and environment to the bulk heartbeat read", async () => {
    const calls: unknown[] = [];
    const provider = createHeartbeatTimelineProvider({
      reader: {
        read: async (input) => {
          calls.push(input);
          return { s1: [{ start: "x", status: "unhealthy" }] };
        },
      },
    });
    const window = {
      from: new Date("2026-12-08T06:00:00Z"),
      to: new Date("2026-12-08T12:00:00Z"),
      buckets: 36,
    };
    const out = await provider.readTimelines({
      systemIds: ["s1"],
      window,
      environmentId: "prod",
      now: window.to,
    });
    expect(out).toEqual({ s1: { buckets: [{ status: "down" }] } });
    expect(calls).toEqual([
      { systemIds: ["s1"], startDate: window.from, endDate: window.to, buckets: 36, environmentId: "prod" },
    ]);
    expect(provider.accessRule.id).toContain("status");
  });
});
