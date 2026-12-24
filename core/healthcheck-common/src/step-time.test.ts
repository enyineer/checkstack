import { describe, expect, it } from "bun:test";
import { stepTimeNotes } from "./step-time";

describe("stepTimeNotes (BC-51)", () => {
  it("names a step that may take longer than the whole check", () => {
    expect(
      stepTimeNotes({
        steps: [{ name: "Sign in", timeMs: 10_000 }, { name: "Open", timeMs: 5000 }, { name: "Read" }],
        totalMs: 5000,
      }),
    ).toEqual(['"Sign in" may take longer than the whole check (5 seconds).']);
  });

  it("warns once about the default limit of a step", () => {
    expect(
      stepTimeNotes({ steps: [{ name: "Open" }, { name: "Read" }], defaultStepMs: 10_000, totalMs: 5000 }),
    ).toEqual(["A step may take 10 seconds, longer than the whole check (5 seconds)."]);
  });

  it("does not mention the default when every step sets its own limit", () => {
    expect(
      stepTimeNotes({ steps: [{ name: "Open", timeMs: 1000 }], defaultStepMs: 10_000, totalMs: 5000 }),
    ).toEqual([]);
  });

  it("says nothing when the steps fit or the total is not known", () => {
    expect(stepTimeNotes({ steps: [{ name: "Open" }], defaultStepMs: 5000, totalMs: 5000 })).toEqual([]);
    expect(stepTimeNotes({ steps: [{ name: "Open", timeMs: 9000 }], totalMs: undefined })).toEqual([]);
  });
});
