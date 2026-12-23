import { describe, expect, it } from "bun:test";
import {
  danglingKindReferences,
  defineTriageIssueKind,
  TriageIssueKindSchema,
} from "./issue-kinds";

describe("defineTriageIssueKind", () => {
  it("builds the qualified id from the plugin", () => {
    expect(
      defineTriageIssueKind({
        plugin: { pluginId: "logstream" },
        id: "log_pattern",
        label: "Log pattern",
        reason: "Log alert",
      }),
    ).toEqual({
      id: "logstream.log_pattern",
      label: "Log pattern",
      reason: "Log alert",
    });
    expect(TriageIssueKindSchema.safeParse("logstream.log_pattern").success).toBe(true);
  });

  it("rejects a dotted id, a bad id and a kind that relates to itself", () => {
    expect(() => defineTriageIssueKind({ plugin: { pluginId: "a" }, id: "a.b.c", label: "x", reason: "x" })).toThrow();
    expect(() => defineTriageIssueKind({ plugin: { pluginId: "Bad" }, id: "Id", label: "x", reason: "x" })).toThrow();
    expect(() =>
      defineTriageIssueKind({ plugin: { pluginId: "a" }, id: "a", label: "x", reason: "x", absorbs: ["a.a"] }),
    ).toThrow();
    expect(TriageIssueKindSchema.safeParse("Not ok").success).toBe(false);
  });

  it("rejects an unqualified demotes / absorbs reference", () => {
    expect(() =>
      defineTriageIssueKind({ plugin: { pluginId: "a" }, id: "a", label: "x", reason: "x", demotes: ["check"] }),
    ).toThrow(/qualified/);
  });
});

describe("danglingKindReferences", () => {
  it("lists references no declared kind satisfies", () => {
    const a = defineTriageIssueKind({
      plugin: { pluginId: "m" },
      id: "maintenance",
      label: "M",
      reason: "M",
      demotes: ["h.check", "x.gone"],
    });
    const b = defineTriageIssueKind({ plugin: { pluginId: "h" }, id: "check", label: "C", reason: "C" });
    expect(danglingKindReferences({ kinds: [a, b] })).toEqual([
      { kind: "m.maintenance", references: "x.gone" },
    ]);
  });
});
