import { describe, expect, it } from "bun:test";
import { failureReason, summarizeAttemptCounts } from "./delivery-attempts";

describe("summarizeAttemptCounts", () => {
  it("folds grouped rows into per-outcome counts", () => {
    expect(
      summarizeAttemptCounts({
        rows: [
          { status: "failure", value: 465 },
          { status: "success", value: 25 },
        ],
      }),
    ).toEqual({ success: 25, failure: 465 });
  });
  it("treats a missing outcome as zero and ignores unknown ones", () => {
    expect(
      summarizeAttemptCounts({ rows: [{ status: "weird", value: 3 }] }),
    ).toEqual({ success: 0, failure: 0 });
  });
});

describe("failureReason", () => {
  it("keeps a real reason", () => {
    expect(failureReason("connect ECONNREFUSED")).toBe("connect ECONNREFUSED");
  });
  it("never records an empty reason", () => {
    expect(failureReason("")).toBe("Strategy reported failure");
    expect(failureReason("   ")).toBe("Strategy reported failure");
    expect(failureReason(undefined)).toBe("Strategy reported failure");
    expect(failureReason(null)).toBe("Strategy reported failure");
  });
});
