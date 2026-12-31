import { describe, expect, it } from "bun:test";
import { emptyDraft } from "./editor-draft.logic";
import {
  checkItemsNote,
  editorIssues,
  initialExpandedSections,
  isTestShortcut,
  issuesBySection,
  type EditorIssueInput,
  resolveEditorDeepLink,
  rulesSummary,
  saveBarWarning,
  sectionAnchor,
} from "./editor-sections.logic";

const base: EditorIssueInput = {
  mode: "create",
  draft: { ...emptyDraft(), strategyId: "http", name: "API", collectors: [{ id: "e1", collectorId: "c", config: {} }] },
  strategyConfigValid: true,
  itemConfigValid: {},
  itemRulesValid: {},
  itemLabel: () => "HTTP request",
  strategyMissing: false,
  missingItemIds: [],
  needsManagedSystem: false,
};

describe("initialExpandedSections", () => {
  it("shows only What to check until a type is picked", () => {
    expect(initialExpandedSections({ mode: "create", draft: emptyDraft(), systemCount: 1 })).toEqual(["what"]);
    expect(
      initialExpandedSections({ mode: "create", draft: { ...emptyDraft(), strategyId: "http" }, systemCount: 1 }),
    ).toEqual(["what", "where"]);
  });

  it("opens edit sections that hold non-default values", () => {
    const draft = {
      ...emptyDraft(),
      strategyId: "http",
      collectors: [{ id: "e", collectorId: "c", config: {}, assertions: [{ field: "x", operator: "exists" as const }] }],
      assignmentDefaults: {
        recoverySeconds: 300,
        retentionConfig: { rawRetentionDays: 3, hourlyRetentionDays: 30, dailyRetentionDays: 365 },
      },
    };
    expect(initialExpandedSections({ mode: "edit", draft, systemCount: 0 })).toEqual(["what", "rules", "alerting", "more"]);
    expect(
      initialExpandedSections({ mode: "edit", draft: { ...emptyDraft(), strategyId: "x" }, systemCount: 2 }),
    ).toEqual(["what", "where"]);
  });
});

describe("editorIssues", () => {
  it("asks for a type first and nothing else", () => {
    expect(editorIssues({ ...base, draft: emptyDraft() }).map((issue) => issue.message)).toEqual([
      "Choose what to check.",
    ]);
  });

  it("anchors each blocker to its section and field", () => {
    const issues = editorIssues({
      ...base,
      draft: { ...base.draft, name: " ", intervalSeconds: 0, assignmentDefaults: { includeLocal: false } },
      strategyConfigValid: false,
      itemConfigValid: { e1: false },
      itemRulesValid: { e1: false },
      needsManagedSystem: true,
    });
    expect(issues.map((issue) => [issue.section, issue.anchor])).toEqual([
      ["what", "hc-strategy-config"],
      ["what", "hc-item-e1"],
      ["what", "hc-name-name"],
      ["rules", "hc-rules-e1"],
      ["where", "hc-schedule-intervalSeconds"],
      ["where", "hc-defaults-locations"],
      ["where", "hc-systems"],
    ]);
    expect(issuesBySection({ issues, revealed: true })).toEqual({ what: 3, rules: 1, where: 3, alerting: 0, more: 0 });
  });

  it("hides per-section counts until the first Save attempt (no '1 to fix' on a fresh form)", () => {
    const issues = editorIssues({ ...base, draft: { ...base.draft, name: "" } });
    expect(issues.length).toBeGreaterThan(0);
    expect(issuesBySection({ issues, revealed: false })).toEqual({ what: 0, rules: 0, where: 0, alerting: 0, more: 0 });
  });

  it("blocks a missing strategy or check item plugin", () => {
    const issues = editorIssues({ ...base, mode: "edit", strategyMissing: true, missingItemIds: ["e1"] });
    expect(issues.map((issue) => issue.message)).toEqual([
      'The "http" check type is not installed; this check cannot be changed until it is.',
      'The "c" check item is not installed; remove it or install its plugin.',
    ]);
  });

  it("blocks failed-run counts the server would reject", () => {
    const issues = editorIssues({
      ...base,
      draft: {
        ...base.draft,
        assignmentDefaults: {
          stateThresholds: { mode: "window", windowSize: 5, degraded: { minFailureCount: 2 }, unhealthy: { minFailureCount: 9 } },
        },
      },
    });
    expect(issues.map((issue) => [issue.section, issue.anchor])).toEqual([["alerting", "hc-defaults-thresholds-degraded"]]);
  });

  it("has no issue for a complete draft", () => {
    expect(editorIssues(base)).toEqual([]);
  });
});

describe("resolveEditorDeepLink", () => {
  it("lands a section hash on its section", () => {
    expect(resolveEditorDeepLink({ hash: "#hc-section-more", node: null })).toEqual({
      section: "more",
      anchor: "hc-section-more",
    });
    expect(resolveEditorDeepLink({ hash: "#hc-item-abc", node: null })?.section).toBe("what");
    expect(resolveEditorDeepLink({ hash: "#hc-systems", node: null })?.section).toBe("where");
  });

  it("keeps every former tree node link working", () => {
    const at = (node: string) => resolveEditorDeepLink({ hash: "", node });
    expect(at("anomaly-template:cfg-1")).toEqual({ section: "more", anchor: "hc-section-more" });
    expect(at("general")?.section).toBe("what");
    expect(at("collector:e1")).toEqual({ section: "what", anchor: "hc-item-e1" });
    expect(at("systems")?.section).toBe("where");
    expect(at("assignment-picker")?.section).toBe("where");
    expect(at("anomaly:cfg-1")?.section).toBe("where");
    expect(at("access")?.section).toBe("more");
    expect(at("assignment:sys-1:thresholds")).toEqual({ section: "where", anchor: "hc-systems", systemId: "sys-1" });
    expect(at("assignment:sys-1:ext:anomaly:cfg-1")?.systemId).toBe("sys-1");
    expect(at("something-else")).toBeUndefined();
    expect(resolveEditorDeepLink({ hash: "", node: null })).toBeUndefined();
  });

  it("prefers the hash over a node", () => {
    expect(resolveEditorDeepLink({ hash: "#hc-section-rules", node: "general" })?.section).toBe("rules");
  });
});

describe("isTestShortcut", () => {
  it("is Ctrl/Cmd+Enter only (Ctrl/Cmd+S saves through the kit)", () => {
    expect(isTestShortcut({ key: "Enter", metaKey: true, ctrlKey: false })).toBe(true);
    expect(isTestShortcut({ key: "Enter", metaKey: false, ctrlKey: true })).toBe(true);
    expect(isTestShortcut({ key: "Enter", metaKey: false, ctrlKey: false })).toBe(false);
    expect(isTestShortcut({ key: "s", metaKey: true, ctrlKey: false })).toBe(false);
  });
});

describe("checkItemsNote (BC-46, BC-49)", () => {
  const ask = (input: Partial<Parameters<typeof checkItemsNote>[0]> = {}) =>
    checkItemsNote({
      mode: "create",
      strategy: { connectionIsTheCheck: true, example: "the answer of a query" },
      itemCount: 0,
      offeredCount: 2,
      ...input,
    });

  it("says that a check of the connection alone is fine", () => {
    expect(ask()).toEqual({
      text: "This check tests the connection. You can also look at more, for example the answer of a query.",
      tone: "neutral",
      blocksSave: false,
    });
  });

  it("asks for something to look at, in the words of the type, and blocks a new check without it", () => {
    const strategy = { connectionIsTheCheck: false, example: "a web address" };
    expect(ask({ strategy })).toEqual({
      text: "Add what this check should look at, for example a web address.",
      tone: "warning",
      blocksSave: true,
    });
    // A stored check may be saved as it is: the person came to change something else.
    expect(ask({ strategy, mode: "edit" })?.blocksSave).toBe(false);
  });

  it("says nothing with an item, without a type, or when the type offers none", () => {
    expect(ask({ itemCount: 1 })).toBeUndefined();
    expect(ask({ strategy: undefined })).toBeUndefined();
    expect(ask({ offeredCount: 0 })).toBeUndefined();
  });
});

describe("saveBarWarning (BC-42)", () => {
  const ask = (input: Partial<Parameters<typeof saveBarWarning>[0]> = {}) =>
    saveBarWarning({ mode: "create", systemCount: 0, attempted: false, complete: false, itemsNote: undefined, ...input });

  it("says nothing on a form somebody just opened", () => {
    expect(ask()).toBeUndefined();
  });

  it("points at the systems after a save attempt, or once everything else is filled in", () => {
    const warning = { message: "Choose a system, or it will not run yet.", anchor: "hc-systems" };
    expect(ask({ attempted: true })).toEqual(warning);
    expect(ask({ complete: true })).toEqual(warning);
    expect(ask({ complete: true, systemCount: 1 })).toBeUndefined();
  });

  it("warns about a stored check that looks at nothing", () => {
    const itemsNote = { text: "Add what this check should look at.", tone: "warning" as const, blocksSave: false };
    expect(ask({ mode: "edit", itemsNote })).toEqual({ message: itemsNote.text, anchor: "hc-items" });
  });
});

describe("rulesSummary", () => {
  it("counts in words", () => {
    expect(rulesSummary({ ruleCount: 0, itemCount: 1 })).toBe("No rules yet");
    expect(rulesSummary({ ruleCount: 1, itemCount: 1 })).toBe("1 rule");
    expect(rulesSummary({ ruleCount: 3, itemCount: 2 })).toBe("3 rules for 2 check items");
  });
});

describe("issues name the field (BC-44)", () => {
  it("says what is missing and points at the field itself", () => {
    const issues = editorIssues({
      ...base,
      itemConfigValid: { e1: false },
      itemProblems: { e1: [{ path: "url", message: "Enter a URL.", kind: "required", fieldId: "field-url" }] },
    });
    expect(issues).toEqual([{ section: "what", anchor: "field-url", message: "HTTP request: enter a URL" }]);
  });

  it("anchors a missing check item at the check items", () => {
    const missingItems = "Add what this check should look at, for example a web address.";
    expect(editorIssues({ ...base, draft: { ...base.draft, collectors: [] }, missingItems })).toEqual([
      { section: "what", anchor: "hc-items", message: missingItems },
    ]);
  });
});

describe("sectionAnchor", () => {
  it("keeps the hc-section-<id> ids deep links and e2e rely on", () => {
    expect(sectionAnchor("what")).toBe("hc-section-what");
    expect(sectionAnchor("more")).toBe("hc-section-more");
  });
});

describe("editorIssues: one system's own thresholds", () => {
  const withDown = (minFailureCount: number) =>
    editorIssues({
      ...base,
      systemWrites: [
        {
          kind: "associate",
          systemId: "s1",
          systemName: "Checkout",
          body: {
            configurationId: "c1",
            enabled: true,
            includeLocal: true,
            stateThresholds: {
              mode: "window",
              windowSize: 5,
              degraded: { minFailureCount: 3 },
              unhealthy: { minFailureCount },
            },
          },
        },
      ],
    });

  it("blocks a count that can never be reached, naming the system", () => {
    expect(withDown(7)).toEqual([
      { section: "where", anchor: "hc-systems", message: "Fix the failed-run counts of Checkout." },
    ]);
  });
  it("accepts a count inside the window", () => {
    expect(withDown(5)).toEqual([]);
  });
});
