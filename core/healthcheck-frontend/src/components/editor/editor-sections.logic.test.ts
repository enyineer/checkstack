import { describe, expect, it } from "bun:test";
import { emptyDraft } from "./editor-draft.logic";
import {
  activeSectionAt,
  anchorScrollBlock,
  editorIssues,
  editorShortcut,
  initialExpandedSections,
  issuesBySection,
  type EditorIssueInput,
  resolveEditorDeepLink,
  saveButtonState,
  shortenAtWord,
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
      "Choose what to check",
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
      'The "http" check type is not installed; this check cannot be changed until it is',
      'The "c" check item is not installed; remove it or install its plugin',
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

describe("editorShortcut", () => {
  it("maps Ctrl/Cmd+S to save and Ctrl/Cmd+Enter to test, nothing without a modifier", () => {
    expect(editorShortcut({ key: "s", metaKey: true, ctrlKey: false })).toBe("save");
    expect(editorShortcut({ key: "S", metaKey: false, ctrlKey: true })).toBe("save");
    expect(editorShortcut({ key: "Enter", metaKey: true, ctrlKey: false })).toBe("test");
    expect(editorShortcut({ key: "Enter", metaKey: false, ctrlKey: false })).toBeUndefined();
    expect(editorShortcut({ key: "a", metaKey: true, ctrlKey: false })).toBeUndefined();
  });
});

describe("anchorScrollBlock", () => {
  it("centres a field but aligns a tall section's top so its heading stays visible", () => {
    expect(anchorScrollBlock({ elementHeight: 40, viewportHeight: 900 })).toBe("center");
    expect(anchorScrollBlock({ elementHeight: 1400, viewportHeight: 900 })).toBe("start");
  });
});

describe("saveButtonState", () => {
  it("says No changes and disables Save on a clean edit", () => {
    expect(saveButtonState({ mode: "edit", dirty: false, failedCount: 0, systemCount: 1 })).toEqual({
      label: "No changes",
      enabled: false,
    });
    expect(saveButtonState({ mode: "edit", dirty: true, failedCount: 0, systemCount: 1 })).toEqual({
      label: "Save",
      enabled: true,
    });
    expect(saveButtonState({ mode: "edit", dirty: false, failedCount: 1, systemCount: 1 }).label).toBe("Retry");
  });

  it("names what a create save does", () => {
    expect(saveButtonState({ mode: "create", dirty: true, failedCount: 0, systemCount: 0 }).label).toBe(
      "Save without running",
    );
    expect(saveButtonState({ mode: "create", dirty: true, failedCount: 0, systemCount: 2 }).label).toBe("Save and start");
  });
});

describe("shortenAtWord", () => {
  it("keeps short text and cuts long text at a word boundary", () => {
    expect(shortenAtWord({ text: "Short line.", max: 40 })).toBe("Short line.");
    expect(shortenAtWord({ text: "Shop runs an HTTP or HTTPS check every minute", max: 20 })).toBe("Shop runs an HTTP...");
  });
});

describe("activeSectionAt", () => {
  const tops = (what: number, rules: number, more: number) => [
    { id: "what", top: what },
    { id: "rules", top: rules },
    { id: "more", top: more },
  ];
  it("marks the last section that scrolled past the offset", () => {
    expect(activeSectionAt({ tops: tops(-800, 40, 900), offset: 120 })).toBe("rules");
    expect(activeSectionAt({ tops: tops(-2000, -900, 100), offset: 120 })).toBe("more");
  });
  it("marks the first section at the top of the page", () => {
    expect(activeSectionAt({ tops: tops(300, 900, 1500), offset: 120 })).toBe("what");
    expect(activeSectionAt({ tops: [], offset: 120 })).toBeUndefined();
  });
  it("marks the last section once the page is scrolled to its end", () => {
    expect(activeSectionAt({ tops: tops(-1500, -300, 400), offset: 120, atBottom: true })).toBe("more");
  });
});
