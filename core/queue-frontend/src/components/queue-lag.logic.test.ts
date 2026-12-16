import { describe, expect, it } from "bun:test";
import { queueLagChipText } from "./queue-lag.logic";

describe("queueLagChipText", () => {
  it("states the pending jobs, and marks critical lag", () => {
    expect(queueLagChipText({ pending: 1204, severity: "warning" })).toBe(
      "Queue lag · 1,204 pending",
    );
    expect(queueLagChipText({ pending: 9, severity: "critical" })).toBe(
      "Queue lag · 9 pending (critical)",
    );
  });
});
