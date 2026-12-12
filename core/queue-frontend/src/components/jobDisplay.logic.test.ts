import { describe, expect, it } from "bun:test";
import { hasRetried } from "./jobDisplay.logic";

describe("hasRetried", () => {
  it("is false for the first attempt", () => {
    expect(hasRetried(0)).toBe(false);
    expect(hasRetried(1)).toBe(false);
  });

  it("is true once a job has retried", () => {
    expect(hasRetried(2)).toBe(true);
    expect(hasRetried(5)).toBe(true);
  });
});
