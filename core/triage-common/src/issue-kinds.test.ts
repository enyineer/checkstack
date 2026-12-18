import { describe, expect, it } from "bun:test";
import {
  danglingKindReferences,
  defineTriageIssueKind,
  TriageIssueKindSchema,
} from "./issue-kinds";

describe("defineTriageIssueKind", () => {
  it("accepts a qualified id and returns the definition", () => {
    const kind = {
      id: "logstream.log_pattern",
      label: "Log pattern",
      reason: "Log alert",
    };
    expect(defineTriageIssueKind(kind)).toBe(kind);
    expect(TriageIssueKindSchema.safeParse("logstream.log_pattern").success).toBe(true);
  });

  it("rejects an unqualified id, a bad id and a kind that relates to itself", () => {
    expect(() => defineTriageIssueKind({ id: "check", label: "x", reason: "x" })).toThrow();
    expect(() => defineTriageIssueKind({ id: "Bad.Id", label: "x", reason: "x" })).toThrow();
    expect(() =>
      defineTriageIssueKind({ id: "a.a", label: "x", reason: "x", absorbs: ["a.a"] }),
    ).toThrow();
    expect(TriageIssueKindSchema.safeParse("Not ok").success).toBe(false);
  });

  it("rejects an unqualified demotes / absorbs reference", () => {
    expect(() =>
      defineTriageIssueKind({ id: "a.a", label: "x", reason: "x", demotes: ["check"] }),
    ).toThrow(/qualified/);
  });
});

describe("danglingKindReferences", () => {
  it("lists references no declared kind satisfies", () => {
    const a = defineTriageIssueKind({
      id: "m.maintenance",
      label: "M",
      reason: "M",
      demotes: ["h.check", "x.gone"],
    });
    const b = defineTriageIssueKind({ id: "h.check", label: "C", reason: "C" });
    expect(danglingKindReferences({ kinds: [a, b] })).toEqual([
      { kind: "m.maintenance", references: "x.gone" },
    ]);
  });
});
