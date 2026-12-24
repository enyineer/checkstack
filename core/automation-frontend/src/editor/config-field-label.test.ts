import { describe, expect, it } from "bun:test";
import { summarizeBlockingIssues } from "./blocking-issues";
import { configFieldLabel, withFieldLabels } from "./config-field-label";
import { partitionIssues } from "./editor-validation";

const schema = {
  type: "object",
  properties: {
    issue_type: { type: "string", title: "Kind of issue" },
    rows: {
      type: "array",
      items: { type: "object", properties: { key: { type: "string", title: "Jira field" } } },
    },
    plain: { type: "string" },
  },
};

describe("the name of a config field", () => {
  it("is the title the form shows, else the key in words", () => {
    expect(configFieldLabel({ schema, path: ["issue_type"] })).toBe("Kind of issue");
    expect(configFieldLabel({ schema, path: ["rows", 2, "key"] })).toBe("Jira field");
    expect(configFieldLabel({ schema, path: ["plain"] })).toBe("Plain");
    expect(configFieldLabel({ schema: undefined, path: ["due_date"] })).toBe("Due date");
  });

  it("is the same on the card and in the save bar", () => {
    const issues = withFieldLabels({
      issues: [{ path: ["actions", 0, "config", "issue_type"], message: "Required" }],
      definition: { actions: [{ action: "integration-jira.create_issue", config: {} }] },
      schemaOf: () => schema,
    });
    const [onCard] = [...partitionIssues(issues).actions.values()].flat();
    expect(onCard).toBe("Kind of issue: enter a value.");
    expect(summarizeBlockingIssues({ definitionIssues: issues })[0]!.message).toBe(
      `Step 1: ${onCard}`,
    );
  });
});
