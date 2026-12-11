import { describe, expect, it } from "bun:test";
import { defineTriageIssueKind, TriageIssueKindSchema } from "./issue-kinds";

describe("defineTriageIssueKind", () => {
  it("accepts a snake_case id and returns the definition", () => {
    const kind = { id: "log_pattern", label: "Log pattern", reason: "Log alert" };
    expect(defineTriageIssueKind(kind)).toBe(kind);
    expect(TriageIssueKindSchema.safeParse("log_pattern").success).toBe(true);
  });

  it("rejects a bad id and a kind that relates to itself", () => {
    expect(() => defineTriageIssueKind({ id: "Bad-Id", label: "x", reason: "x" })).toThrow();
    expect(() =>
      defineTriageIssueKind({ id: "a", label: "x", reason: "x", absorbs: ["a"] }),
    ).toThrow();
    expect(TriageIssueKindSchema.safeParse("Not ok").success).toBe(false);
  });
});
