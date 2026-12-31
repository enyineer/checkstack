import { describe, expect, it } from "bun:test";
import {
  activeSectionAt,
  anchorScrollBlock,
  editorSaveState,
  editorSectionAnchor,
  isSaveShortcut,
  issueCountsBySection,
  sectionOfAnchor,
  shortenAtWord,
  shouldShowSectionIndex,
} from "./editor-page.logic";

const sections = [
  { id: "basics", title: "Basics" },
  { id: "schedule", title: "Schedule" },
] as const;

describe("editorSaveState", () => {
  it("offers the page's create label in create mode", () => {
    expect(
      editorSaveState({ mode: "create", dirty: false, failedCount: 0, createLabel: "Schedule maintenance" }),
    ).toEqual({ label: "Schedule maintenance", enabled: true });
  });

  it("create mode that edits existing state (requireChanges) is disabled until dirty", () => {
    expect(
      editorSaveState({ mode: "create", dirty: false, failedCount: 0, createLabel: "Save settings", requireChanges: true }),
    ).toEqual({ label: "No changes", enabled: false });
    expect(
      editorSaveState({ mode: "create", dirty: true, failedCount: 0, createLabel: "Save settings", requireChanges: true }),
    ).toEqual({ label: "Save settings", enabled: true });
  });

  it("disables Save in edit mode until something changes", () => {
    expect(editorSaveState({ mode: "edit", dirty: false, failedCount: 0 })).toEqual({
      label: "No changes",
      enabled: false,
    });
    expect(editorSaveState({ mode: "edit", dirty: true, failedCount: 0 })).toEqual({
      label: "Save changes",
      enabled: true,
    });
  });

  it("offers another try after a failed step in edit, keeps the create label in create", () => {
    expect(editorSaveState({ mode: "edit", dirty: false, failedCount: 1 }).label).toBe("Try again");
    expect(
      editorSaveState({ mode: "create", dirty: true, failedCount: 2, createLabel: "Save and start" }).label,
    ).toBe("Save and start");
  });
});

describe("issueCountsBySection", () => {
  it("counts blockers per section, zero for clean ones", () => {
    expect(
      issueCountsBySection({
        sections,
        issues: [
          { section: "basics", anchor: "a", message: "Enter a title" },
          { section: "basics", anchor: "b", message: "Pick a system" },
        ],
      }),
    ).toEqual({ basics: 2, schedule: 0 });
  });
});

describe("sectionOfAnchor", () => {
  it("resolves a section anchor and an issue's field anchor", () => {
    expect(
      sectionOfAnchor({ anchor: editorSectionAnchor({ prefix: "mt", section: "schedule" }), prefix: "mt", sections }),
    ).toBe("schedule");
    expect(
      sectionOfAnchor({
        anchor: "mt-title",
        prefix: "mt",
        sections,
        issues: [{ section: "basics", anchor: "mt-title", message: "Enter a title" }],
      }),
    ).toBe("basics");
    expect(sectionOfAnchor({ anchor: "elsewhere", prefix: "mt", sections })).toBeUndefined();
  });
});

describe("isSaveShortcut", () => {
  it("is Ctrl or Cmd + S only", () => {
    expect(isSaveShortcut({ key: "s", metaKey: true, ctrlKey: false })).toBe(true);
    expect(isSaveShortcut({ key: "S", metaKey: false, ctrlKey: true })).toBe(true);
    expect(isSaveShortcut({ key: "s", metaKey: false, ctrlKey: false })).toBe(false);
    expect(isSaveShortcut({ key: "Enter", metaKey: true, ctrlKey: false })).toBe(false);
  });
});

describe("activeSectionAt", () => {
  const tops = [
    { id: "a", top: -400 },
    { id: "b", top: 80 },
    { id: "c", top: 700 },
  ];
  it("is the last section whose top passed the offset", () => {
    expect(activeSectionAt({ tops, offset: 120 })).toBe("b");
  });
  it("is the last section when scrolled to the end", () => {
    expect(activeSectionAt({ tops, offset: 120, atBottom: true })).toBe("c");
  });
  it("is the first section when none passed the offset", () => {
    expect(activeSectionAt({ tops: [{ id: "a", top: 300 }], offset: 120 })).toBe("a");
  });
});

describe("shortenAtWord / anchorScrollBlock", () => {
  it("cuts at a word with an ellipsis", () => {
    expect(shortenAtWord({ text: "Runs every minute on three systems", max: 20 })).toBe("Runs every minute...");
    expect(shortenAtWord({ text: "short", max: 20 })).toBe("short");
  });
  it("aligns tall elements to the top and centers fields", () => {
    expect(anchorScrollBlock({ elementHeight: 600, viewportHeight: 800 })).toBe("start");
    expect(anchorScrollBlock({ elementHeight: 40, viewportHeight: 800 })).toBe("center");
  });
});

describe("shouldShowSectionIndex", () => {
  it("hides the index below three sections and shows it from three", () => {
    expect(shouldShowSectionIndex({ sectionCount: 0 })).toBe(false);
    expect(shouldShowSectionIndex({ sectionCount: 1 })).toBe(false);
    expect(shouldShowSectionIndex({ sectionCount: 2 })).toBe(false);
    expect(shouldShowSectionIndex({ sectionCount: 3 })).toBe(true);
    expect(shouldShowSectionIndex({ sectionCount: 8 })).toBe(true);
  });
});
