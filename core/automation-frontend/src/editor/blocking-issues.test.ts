/**
 * What the save bar lists after a save attempt: the page's own fields, then
 * each problem of the definition in the words its card shows.
 */
import { describe, expect, it } from "bun:test";
import { summarizeBlockingIssues } from "./blocking-issues";
import { partitionIssues } from "./editor-validation";

describe("summarizeBlockingIssues", () => {
  it("returns no blockers when everything is valid", () => {
    expect(
      summarizeBlockingIssues({ definitionIssues: [] }),
    ).toEqual([]);
  });

  it("includes the name error targeting the name field", () => {
    const blockers = summarizeBlockingIssues({
      nameError: "Name is required",
      definitionIssues: [],
    });
    expect(blockers).toEqual([
      { message: "Name is required", target: { kind: "field", field: "name" } },
    ]);
  });

  it("includes the run-as error targeting the run-as field", () => {
    const blockers = summarizeBlockingIssues({
      runAsError: "A service account is required",
      definitionIssues: [],
    });
    expect(blockers).toEqual([
      {
        message: "A service account is required",
        target: { kind: "field", field: "runAs" },
      },
    ]);
  });

  it("formats a definition issue as `path: message`", () => {
    const blockers = summarizeBlockingIssues({
      definitionIssues: [
        { path: ["triggers", 0, "kind"], message: "Required" },
      ],
    });
    expect(blockers).toEqual([
      {
        message: "Trigger 1: Kind: enter a value.",
        target: { kind: "definition", path: ["triggers", 0, "kind"] },
      },
    ]);
  });

  it("renders a top-level (pathless) definition issue as just its message", () => {
    const blockers = summarizeBlockingIssues({
      definitionIssues: [
        { path: [], message: "An automation needs at least one trigger." },
      ],
    });
    expect(blockers).toEqual([
      {
        message: "An automation needs at least one trigger.",
        target: { kind: "definition", path: [] },
      },
    ]);
  });

  it("orders blockers name → run-as → definition issues", () => {
    const blockers = summarizeBlockingIssues({
      nameError: "Name is required",
      runAsError: "A service account is required",
      definitionIssues: [{ path: ["actions"], message: "bad" }],
    });
    expect(blockers.map((b) => b.target)).toEqual([
      { kind: "field", field: "name" },
      { kind: "field", field: "runAs" },
      { kind: "definition", path: ["actions"] },
    ]);
  });
});

describe("one problem, one card", () => {
  const issues = [
    { path: ["triggers", 0, "target"], message: "Pick the systems this is about." },
    { path: ["triggers", 1, "config", "cron"], message: "Required" },
    { path: ["conditions", 0], message: "Write the condition." },
    { path: ["actions", 0, "config", "title"], message: "Required" },
    { path: ["actions", 1, "choose", 0, "sequence", 2, "config", "body"], message: "Required" },
    { path: ["actions", 1, "choose", 0, "when"], message: "Required" },
    { path: ["actions", 2, "repeat", "sequence", 0, "parallel", 1, "id"], message: "Required" },
  ];

  it("marks exactly one card per problem, in the same words as the list", () => {
    const listed = summarizeBlockingIssues({ definitionIssues: issues });
    expect(listed[0]!.message).toBe("Trigger 1: Pick the systems this is about.");
    for (const [index, issue] of issues.entries()) {
      const { actions, triggers, conditions, other } = partitionIssues([issue]);
      const marks = [...actions.values(), ...triggers.values(), ...conditions.values()].flat();
      expect(other).toEqual([]);
      expect(marks).toHaveLength(1);
      expect(listed[index]!.message.endsWith(marks[0]!)).toBe(true);
    }
  });
});
