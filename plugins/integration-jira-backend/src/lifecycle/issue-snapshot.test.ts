import { describe, it, expect } from "bun:test";
import {
  diffSnapshots,
  normalizeJiraIssue,
  parseJiraTimestamp,
} from "./issue-snapshot";
import { rawIssue, snapshot } from "./test-fixtures";

describe("parseJiraTimestamp", () => {
  it("parses Jira's colon-less offsets into ISO UTC", () => {
    expect(parseJiraTimestamp("2026-12-01T11:30:00.000+0100")).toBe(
      "2026-12-01T10:30:00.000Z",
    );
  });

  it("returns undefined for missing or garbage input", () => {
    expect(parseJiraTimestamp(undefined)).toBeUndefined();
    expect(parseJiraTimestamp("not a date")).toBeUndefined();
  });
});

describe("normalizeJiraIssue", () => {
  it("normalizes a Jira search hit, de-duplicating and sorting labels and components", () => {
    const result = normalizeJiraIssue({
      id: "10001",
      key: "OPS-12",
      fields: {
        summary: "Checkout fails",
        status: { name: "In Progress", statusCategory: { key: "indeterminate" } },
        labels: ["zeta", "alpha", "alpha"],
        components: [{ name: "Payments" }, { name: "API" }],
        issuetype: { name: "Incident" },
        priority: { name: "High" },
        assignee: null,
        created: "2026-12-01T10:00:00.000+0000",
        updated: "2026-12-02T10:00:00.000+0000",
      },
    });
    expect(result).toEqual({
      issueId: "10001",
      issueKey: "OPS-12",
      projectKey: "OPS",
      summary: "Checkout fails",
      status: "In Progress",
      statusCategory: "indeterminate",
      issueType: "Incident",
      priority: "High",
      assignee: undefined,
      labels: ["alpha", "zeta"],
      components: ["API", "Payments"],
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-02T10:00:00.000Z",
    });
  });

  it("derives the project key from multi-dash keys and maps unknown categories", () => {
    const raw = rawIssue(snapshot({ issueKey: "MY-PROJ-7" }));
    (raw.fields as { status: unknown }).status = {
      name: "Weird",
      statusCategory: { key: "undefined" },
    };
    const result = normalizeJiraIssue(raw);
    expect(result?.projectKey).toBe("MY-PROJ");
    expect(result?.statusCategory).toBe("indeterminate");
  });

  it("rejects objects that are not issues", () => {
    expect(normalizeJiraIssue({ foo: 1 })).toBeUndefined();
    expect(
      normalizeJiraIssue({ id: "1", key: "A-1", fields: { updated: "x", created: "y" } }),
    ).toBeUndefined();
  });

  it("round-trips the test fixture", () => {
    const s = snapshot({ labels: ["a"], components: ["API"], priority: "Low" });
    expect(normalizeJiraIssue(rawIssue(s))).toEqual(s);
  });
});

describe("diffSnapshots", () => {
  it("reports every current label/component as added for a new issue", () => {
    const current = snapshot({ labels: ["outage"], components: ["API"] });
    expect(diffSnapshots({ previous: undefined, current })).toEqual({
      labelsAdded: ["outage"],
      labelsRemoved: [],
      componentsAdded: ["API"],
      componentsRemoved: [],
      statusChanged: false,
      statusCategoryChanged: false,
      summaryChanged: false,
      fields: [],
    });
  });

  it("detects label, component and status changes", () => {
    const previous = snapshot({ labels: ["a", "b"], components: ["API"] });
    const current = snapshot({
      labels: ["b", "c"],
      components: ["Web"],
      status: "Done",
      statusCategory: "done",
    });
    const changes = diffSnapshots({ previous, current });
    expect(changes.labelsAdded).toEqual(["c"]);
    expect(changes.labelsRemoved).toEqual(["a"]);
    expect(changes.componentsAdded).toEqual(["Web"]);
    expect(changes.componentsRemoved).toEqual(["API"]);
    expect(changes.statusChanged).toBe(true);
    expect(changes.statusCategoryChanged).toBe(true);
    expect(changes.fields).toEqual(["labels", "components", "status"]);
  });

  it("treats a label's case change as no change", () => {
    const changes = diffSnapshots({
      previous: snapshot({ labels: ["Outage"] }),
      current: snapshot({ labels: ["outage"] }),
    });
    expect(changes.fields).toEqual([]);
  });

  it("reports untracked-only differences as no tracked field change", () => {
    const changes = diffSnapshots({
      previous: snapshot(),
      current: snapshot({ updatedAt: "2026-12-02T00:00:00.000Z" }),
    });
    expect(changes.fields).toEqual([]);
  });
});
