import { describe, expect, it } from "bun:test";
import { evaluateVisibility, type PodReport } from "./visibility";

const now = Date.parse("2026-12-18T12:00:00Z");
const at = (secondsAgo: number) => new Date(now - secondsAgo * 1000);
const report = (podId: string, sees: string[], secondsAgo = 5): PodReport => ({
  podId,
  adapterId: "local",
  lastSeenAt: at(secondsAgo),
  seesPodIds: sees,
});

describe("pod visibility of a shared folder", () => {
  it("is fine when every running pod sees every other", () => {
    const result = evaluateVisibility({
      adapterId: "local",
      sizeClasses: ["large"],
      thisPodId: "a",
      now,
      reports: [report("a", ["a", "b"]), report("b", ["a", "b"])],
    });
    expect(result.allVisible).toBe(true);
    expect(result.warning).toBeUndefined();
  });

  it("warns when a pod cannot see a running peer's marker", () => {
    const result = evaluateVisibility({
      adapterId: "local",
      sizeClasses: ["large"],
      thisPodId: "a",
      now,
      reports: [report("a", ["a"]), report("b", ["b"])],
    });
    expect(result.allVisible).toBe(false);
    expect(result.warning).toContain("missing on the others");
    expect(result.pods.find((p) => p.podId === "a")?.missingPodIds).toEqual([
      "b",
    ]);
  });

  it("ignores a pod that left (stale report) and is fine with one pod", () => {
    const result = evaluateVisibility({
      adapterId: "local",
      sizeClasses: ["small"],
      thisPodId: "a",
      now,
      reports: [report("a", ["a"]), report("gone", ["gone"], 600)],
    });
    expect(result.allVisible).toBe(true);
    expect(result.pods).toHaveLength(1);
  });
});
