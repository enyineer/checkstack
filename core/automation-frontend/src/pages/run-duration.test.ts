import { NO_VALUE } from "@checkstack/ui";
import { describe, expect, it } from "bun:test";
import { runElapsed } from "./run-duration";

describe("runElapsed", () => {
  it("returns the placeholder when the run has not finished", () => {
    expect(runElapsed({ startedAt: "2026-01-01T00:00:00Z", finishedAt: null })).toBe(NO_VALUE);
    expect(runElapsed({ startedAt: "2026-01-01T00:00:00Z", finishedAt: undefined })).toBe(NO_VALUE);
  });

  it("uses the shared compact style with sub-second precision", () => {
    const elapsed = (finishedAt: string) =>
      runElapsed({ startedAt: "2026-01-01T00:00:00.000Z", finishedAt });
    expect(elapsed("2026-01-01T00:00:00.450Z")).toBe("450 ms");
    expect(elapsed("2026-01-01T00:00:12.300Z")).toBe("12.3 s");
    expect(elapsed("2026-01-01T00:02:30.000Z")).toBe("2 min 30 s");
  });

  it("accepts Date instances as well as strings", () => {
    expect(
      runElapsed({
        startedAt: new Date("2026-01-01T00:00:00.000Z"),
        finishedAt: new Date("2026-01-01T00:00:01.000Z"),
      }),
    ).toBe("1.0 s");
  });
});
