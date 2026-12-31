import { describe, expect, it } from "bun:test";
import { reportedIssuesToErrors, withReportedIssues } from "./reportedIssues.logic";

describe("withReportedIssues", () => {
  it("stores a field's problems and replaces them on the next report", () => {
    const first = withReportedIssues({ current: {}, key: "steps", issues: [{ path: [1, "url"], message: "Bad" }] });
    expect(first).toEqual({ steps: [{ path: [1, "url"], message: "Bad" }] });
    const second = withReportedIssues({ current: first, key: "steps", issues: [{ path: [], message: "Other" }] });
    expect(second).toEqual({ steps: [{ path: [], message: "Other" }] });
  });

  it("returns the same object for a repeat, so the form does not re-render", () => {
    const current = withReportedIssues({ current: {}, key: "steps", issues: [{ path: [0], message: "x" }] });
    expect(withReportedIssues({ current, key: "steps", issues: [{ path: [0], message: "x" }] })).toBe(current);
    const empty = {};
    expect(withReportedIssues({ current: empty, key: "steps", issues: [] })).toBe(empty);
  });

  it("an empty report clears the field", () => {
    const current = withReportedIssues({ current: {}, key: "steps", issues: [{ path: [0], message: "x" }] });
    expect(withReportedIssues({ current, key: "steps", issues: [] })).toEqual({});
  });
});

describe("reportedIssuesToErrors", () => {
  it("keys nested problems by dotted path and whole-field problems by the field", () => {
    expect(
      reportedIssuesToErrors({
        reported: {
          steps: [
            { path: [2, "url"], message: "No such step" },
            { path: [2, "url"], message: "second is ignored" },
            { path: [], message: "Whole" },
          ],
        },
      }),
    ).toEqual({ "steps.2.url": "No such step", steps: "Whole" });
  });
});
