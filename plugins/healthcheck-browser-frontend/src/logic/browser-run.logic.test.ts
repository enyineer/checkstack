import { describe, expect, it } from "bun:test";
import {
  outlineFrame,
  captionOfLabel,
  cardStatus,
  describeMatchCount,
  parseBrowserRun,
  pictureOf,
  screenshotOf,
  stepIndexOfLabel,
  variableValues,
} from "./browser-run.logic";
import { SAMPLE_STEPS, failingEnvelope, snapshotEnvelope } from "./fixtures";

describe("parseBrowserRun", () => {
  it("reads the trace and maps the screenshot to the step named in its label", () => {
    const run = parseBrowserRun({ envelope: failingEnvelope({ itemId: "e1" }), itemId: "e1", steps: SAMPLE_STEPS });
    expect(run.trace.map((entry) => entry.status)).toEqual(["passed", "passed", "passed", "failed", "skipped"]);
    expect(run.trace[3]?.suggestions?.[0]).toEqual({ role: "button", name: "Log in" });
    expect(run.screenshots).toHaveLength(1);
    expect(run.screenshots[0]?.stepId).toBe("sign_in");
    expect(run.screenshots[0]?.src.startsWith("data:image/svg+xml;base64,")).toBe(true);
    expect(screenshotOf({ screenshots: run.screenshots, stepId: "sign_in" })?.label).toContain("Sign in");
    expect(screenshotOf({ screenshots: run.screenshots, stepId: "open_login" })).toBeUndefined();
  });

  it("keeps an omitted screenshot as a placeholder with its reason, not as a broken picture", () => {
    const envelope = failingEnvelope({ itemId: "e1" });
    const sections = envelope.sections.map((section) =>
      section.kind === "body" && section.binary === true
        ? { ...section, text: "", byteLength: 0, omitted: "No screenshot: larger than the 180 KB limit" }
        : section,
    );
    const run = parseBrowserRun({ envelope: { ...envelope, sections }, itemId: "e1", steps: SAMPLE_STEPS });
    const shot = screenshotOf({ screenshots: run.screenshots, stepId: "sign_in" });
    expect(shot?.omitted).toBe("No screenshot: larger than the 180 KB limit");
    expect(pictureOf({ screenshot: shot })).toBeUndefined();
    expect(pictureOf({ screenshot: run.screenshots[0] })).toBeUndefined();
  });

  it("reads the page snapshot", () => {
    const run = parseBrowserRun({ envelope: snapshotEnvelope({ itemId: "e1" }), itemId: "e1", steps: SAMPLE_STEPS });
    expect(run.snapshot?.elements).toHaveLength(4);
    expect(run.snapshot?.viewport.width).toBe(1280);
  });

  it("ignores another item's captures and malformed sections", () => {
    const other = parseBrowserRun({ envelope: failingEnvelope({ itemId: "e2" }), itemId: "e1", steps: SAMPLE_STEPS });
    expect(other).toEqual({ trace: [], screenshots: [] });
    const broken = failingEnvelope({ itemId: "e1" });
    const sections = broken.sections.map((section) =>
      section.kind === "body" && section.id.endsWith("stepTrace") ? { ...section, text: "{not json" } : section,
    );
    expect(parseBrowserRun({ envelope: { ...broken, sections }, itemId: "e1", steps: SAMPLE_STEPS }).trace).toEqual([]);
    expect(parseBrowserRun({ envelope: undefined, itemId: "e1", steps: [] })).toEqual({ trace: [], screenshots: [] });
  });

  it("drops trace entries that do not fit the shape", () => {
    const envelope = failingEnvelope({ itemId: "e1" });
    const sections = envelope.sections.map((section) =>
      section.kind === "body" && section.id.endsWith("stepTrace")
        ? { ...section, text: JSON.stringify([{ id: "a", type: "goto", status: "passed", durationMs: 1 }, { nope: true }]) }
        : section,
    );
    expect(parseBrowserRun({ envelope: { ...envelope, sections }, itemId: "e1", steps: [] }).trace).toHaveLength(1);
  });
});

describe("helpers", () => {
  it("reads the step number of a screenshot label", () => {
    expect(stepIndexOfLabel({ label: "3. Click button 'x'" })).toBe(2);
    expect(stepIndexOfLabel({ label: "no number" })).toBeUndefined();
    expect(stepIndexOfLabel({ label: "0. zero" })).toBeUndefined();
  });

  it("derives the card status", () => {
    expect(cardStatus({ entry: undefined, running: false })).toBe("notRun");
    expect(cardStatus({ entry: undefined, running: true })).toBe("running");
    expect(cardStatus({ entry: { id: "a", type: "goto", status: "failed", durationMs: 1 }, running: false })).toBe("failed");
  });

  it("describes match counts and collects variables", () => {
    expect(describeMatchCount({ count: 0 })).toBe("No element matches");
    expect(describeMatchCount({ count: 1 })).toBe("1 element matches");
    expect(describeMatchCount({ count: 2 })).toBe("2 elements match");
    expect(
      variableValues({ trace: [{ id: "read", type: "extract", status: "passed", durationMs: 1, variables: { value: "x" } }] }),
    ).toEqual({ read: { value: "x" } });
  });
});

describe("captionOfLabel", () => {
  it("finds the step caption in the section label, with one or several check items", () => {
    expect(captionOfLabel({ label: "Screenshots · 3. Click button 'Go'" })).toBe("3. Click button 'Go'");
    expect(captionOfLabel({ label: "Browser flow · Screenshots · 12. Open a · b" })).toBe("12. Open a · b");
    expect(captionOfLabel({ label: "plain" })).toBe("plain");
  });
});

describe("outlineFrame", () => {
  const box = { x: 1, y: 2, width: 3, height: 4 };
  const entry = (status: "passed" | "failed", withBox = true) => ({
    id: "s",
    type: "click",
    status,
    durationMs: 1,
    ...(withBox ? { box } : {}),
  });

  it("puts a passed acting step's box on the page before it", () => {
    expect(outlineFrame({ stepType: "click", entry: entry("passed") })).toBe("before");
    expect(outlineFrame({ stepType: "fill", entry: entry("passed") })).toBe("before");
  });

  it("keeps the box on the step's own screenshot for a failure, a check or a wait", () => {
    expect(outlineFrame({ stepType: "click", entry: entry("failed") })).toBe("own");
    expect(outlineFrame({ stepType: "check", entry: entry("passed") })).toBe("own");
    expect(outlineFrame({ stepType: "waitFor", entry: entry("passed") })).toBe("own");
    expect(outlineFrame({ stepType: "click", entry: entry("passed", false) })).toBe("own");
    expect(outlineFrame({ stepType: "click", entry: undefined })).toBe("own");
  });
});
