import { describe, expect, it } from "bun:test";
import { encodeHealthCheckJobId, nameCheckSchedules } from "./queue-executor";

describe("nameCheckSchedules", () => {
  it("tells the schedules of one check apart by system and environment", () => {
    const ids = [
      encodeHealthCheckJobId({ configId: "c1", systemId: "s1", environmentId: null }),
      encodeHealthCheckJobId({ configId: "c1", systemId: "s1", environmentId: "e1" }),
      encodeHealthCheckJobId({ configId: "c1", systemId: "gone", environmentId: null }),
      encodeHealthCheckJobId({ configId: "gone", systemId: "s1", environmentId: null }),
      "another-job",
    ];
    const names = nameCheckSchedules({
      scheduleIds: ids,
      checks: [{ id: "c1", name: "API uptime" }],
      systems: [{ id: "s1", name: "Checkout" }],
      environments: [{ id: "e1", name: "Production" }],
    });
    expect(ids.map((id) => names.get(id))).toEqual([
      "API uptime on Checkout",
      "API uptime on Checkout (Production)",
      "API uptime",
      undefined,
      undefined,
    ]);
  });
});
