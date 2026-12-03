import { describe, it, expect } from "bun:test";
import { extractWatchKey, matchesIssueFilter } from "./issue-filter";
import { snapshot } from "./test-fixtures";

describe("matchesIssueFilter", () => {
  const issue = snapshot({ labels: ["outage", "db"], components: ["API", "Payments"] });

  it("matches on project alone (case-insensitive)", () => {
    expect(matchesIssueFilter({ issue, filter: { projectKey: "ops" } })).toBe(true);
    expect(matchesIssueFilter({ issue, filter: { projectKey: "SUP" } })).toBe(false);
  });

  it("requires at least one listed component", () => {
    expect(
      matchesIssueFilter({
        issue,
        filter: { projectKey: "OPS", components: [{ name: "web" }, { name: "payments" }] },
      }),
    ).toBe(true);
    expect(
      matchesIssueFilter({ issue, filter: { projectKey: "OPS", components: [{ name: "Web" }] } }),
    ).toBe(false);
  });

  it("matches labels with any (default) and all semantics", () => {
    const labels = [{ label: "Outage" }, { label: "security" }];
    expect(matchesIssueFilter({ issue, filter: { projectKey: "OPS", labels } })).toBe(true);
    expect(
      matchesIssueFilter({ issue, filter: { projectKey: "OPS", labels, labelMatch: "all" } }),
    ).toBe(false);
    expect(
      matchesIssueFilter({
        issue,
        filter: {
          projectKey: "OPS",
          labels: [{ label: "outage" }, { label: "db" }],
          labelMatch: "all",
        },
      }),
    ).toBe(true);
  });

  it("ignores blank filter rows", () => {
    expect(
      matchesIssueFilter({
        issue: snapshot(),
        filter: { projectKey: "OPS", labels: [{ label: " " }], components: [{ name: "" }] },
      }),
    ).toBe(true);
  });

  it("excludes Done issues only when asked to", () => {
    const done = snapshot({ status: "Closed", statusCategory: "done" });
    expect(matchesIssueFilter({ issue: done, filter: { projectKey: "OPS" } })).toBe(true);
    expect(
      matchesIssueFilter({ issue: done, filter: { projectKey: "OPS", excludeDone: true } }),
    ).toBe(false);
  });
});

describe("extractWatchKey", () => {
  it("extracts and upper-cases the project key", () => {
    expect(extractWatchKey({ connectionId: "c1", projectKey: " ops " })).toEqual({
      connectionId: "c1",
      projectKey: "OPS",
    });
  });

  it("ignores half-filled configs", () => {
    expect(extractWatchKey({ connectionId: "c1" })).toBeUndefined();
    expect(extractWatchKey(undefined)).toBeUndefined();
    expect(extractWatchKey({ connectionId: "", projectKey: "OPS" })).toBeUndefined();
  });
});
