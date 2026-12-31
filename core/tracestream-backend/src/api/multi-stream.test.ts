import { describe, expect, it } from "bun:test";
import { mergeServicesAcrossStreams } from "./multi-stream";

describe("mergeServicesAcrossStreams", () => {
  const older = new Date("2026-01-01T00:00:00Z");
  const newer = new Date("2026-01-01T01:00:00Z");

  it("merges a service seen in two streams and orders newest first", () => {
    const merged = mergeServicesAcrossStreams([
      {
        streamId: "s1",
        services: [
          { serviceName: "api", operationCount: 2, lastSeenAt: older },
          { serviceName: "db", operationCount: 1, lastSeenAt: older },
        ],
      },
      {
        streamId: "s2",
        services: [{ serviceName: "api", operationCount: 3, lastSeenAt: newer }],
      },
    ]);
    expect(merged).toEqual([
      { serviceName: "api", operationCount: 5, lastSeenAt: newer, streamIds: ["s1", "s2"] },
      { serviceName: "db", operationCount: 1, lastSeenAt: older, streamIds: ["s1"] },
    ]);
  });

  it("returns nothing for no streams", () => {
    expect(mergeServicesAcrossStreams([])).toEqual([]);
  });
});
