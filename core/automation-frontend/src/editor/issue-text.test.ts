import { describe, expect, it } from "bun:test";
import { describeIssue, describeIssueWithPlace } from "./issue-text";
import { findTemplatePlaceholders } from "./template-placeholders";

describe("describeIssue", () => {
  it("explains a missing trigger", () => {
    expect(
      describeIssue({ tail: ["triggers"], path: ["triggers"], message: "Too small: expected array to have >=1 items" }),
    ).toBe("Add at least one trigger.");
  });

  it("names the field for missing values", () => {
    expect(
      describeIssue({ tail: ["config", "title"], path: ["actions", 0, "config", "title"], message: "Too small: expected string to have >=1 characters" }),
    ).toBe("Title: enter a value.");
    expect(
      describeIssue({ tail: ["config", "systemIds"], path: [], message: "Too small: expected array to have >=1 items" }),
    ).toBe("System IDs: add at least one.");
    expect(
      describeIssue({ tail: ["config", "severity"], path: [], message: "Invalid input: expected string, received undefined" }),
    ).toBe("Severity: enter a value.");
  });

  it("lists enum choices", () => {
    expect(
      describeIssue({ tail: ["config", "severity"], path: [], message: 'Invalid option: expected one of "minor"|"major"' }),
    ).toBe('Severity: choose one of "minor", "major".');
  });

  it("keeps unknown messages, prefixed with the field", () => {
    expect(describeIssue({ tail: ["config", "x"], path: [], message: "weird" })).toBe("X: weird");
    expect(describeIssue({ tail: [], path: [], message: "weird" })).toBe("weird");
  });
});

describe("findTemplatePlaceholders", () => {
  it("reports each unfilled placeholder with its definition path", () => {
    const issues = findTemplatePlaceholders({
      triggers: [{ event: "x", config: { connectionId: "REPLACE_JIRA_CONNECTION" } }],
      actions: [{ choose: [{ when: "true", sequence: [{ action: "a", config: { systemIds: ["REPLACE_SYSTEM"] } }] }] }],
    });
    expect(issues).toEqual([
      {
        path: ["triggers", 0, "config", "connectionId"],
        message: "Replace the template placeholder REPLACE_JIRA_CONNECTION with a real value.",
      },
      {
        path: ["actions", 0, "choose", 0, "sequence", 0, "config", "systemIds", 0],
        message: "Replace the template placeholder REPLACE_SYSTEM with a real value.",
      },
    ]);
  });

  it("finds nothing in a filled-in definition", () => {
    expect(findTemplatePlaceholders({ triggers: [{ event: "x", config: { connectionId: "c1" } }] })).toEqual([]);
  });
});

describe("describeIssueWithPlace", () => {
  it("names the step, trigger or condition the issue is about", () => {
    expect(
      describeIssueWithPlace({ path: ["actions", 1, "config", "title"], message: "reads as empty" }),
    ).toBe("Step 2, Title: reads as empty");
    expect(
      describeIssueWithPlace({ path: ["triggers", 0, "filter"], message: "reads as empty" }),
    ).toBe("Trigger 1, Filter: reads as empty");
    expect(describeIssueWithPlace({ path: ["name"], message: "too long" })).toBe("Name: too long");
  });
});
