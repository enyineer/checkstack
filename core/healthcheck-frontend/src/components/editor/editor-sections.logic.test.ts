import { describe, expect, it } from "bun:test";
import { emptyDraft } from "./editor-draft.logic";
import {
  createSaveLabel,
  editorIssues,
  initialExpandedSections,
  isTestShortcut,
  issuesBySection,
  type EditorIssueInput,
  resolveEditorDeepLink,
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
      ["what", "hc-name-name"],
      ["what", "hc-strategy-config"],
      ["what", "hc-item-e1"],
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

describe("createSaveLabel", () => {
  it("names what a create save does", () => {
    expect(createSaveLabel({ systemCount: 0 })).toBe("Save without running");
    expect(createSaveLabel({ systemCount: 2 })).toBe("Save and start");
  });
});

describe("sectionAnchor", () => {
  it("keeps the hc-section-<id> ids deep links and e2e rely on", () => {
    expect(sectionAnchor("what")).toBe("hc-section-what");
    expect(sectionAnchor("more")).toBe("hc-section-more");
  });
});
