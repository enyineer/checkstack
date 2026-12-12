import { describe, expect, it } from "bun:test";
import {
  AUTOMATION_FIELD_HELP,
  FieldHelpSchema,
  renderFieldHelpMarkdown,
} from "./field-help";

describe("automation field help", () => {
  it("every entry satisfies the schema", () => {
    for (const [id, help] of Object.entries(AUTOMATION_FIELD_HELP)) {
      const parsed = FieldHelpSchema.safeParse(help);
      expect(parsed.success, id).toBe(true);
    }
  });

  it("uses no em dashes and keeps summaries to one sentence-ish length", () => {
    for (const [id, help] of Object.entries(AUTOMATION_FIELD_HELP) as Array<
      [string, { summary: string; details?: string }]
    >) {
      expect(JSON.stringify(help), id).not.toContain("—");
      expect(help.summary.length, id).toBeLessThan(140);
    }
  });

  it("covers the core editor surfaces", () => {
    for (const id of [
      "trigger.event",
      "trigger.filter",
      "condition.expression",
      "template.syntax",
      "automation.runAs",
      "automation.mode",
      "test.runNow",
    ] as const) {
      expect(AUTOMATION_FIELD_HELP[id].summary.length).toBeGreaterThan(0);
    }
  });

  it("tells authors a condition takes no {{ }}", () => {
    expect(AUTOMATION_FIELD_HELP["condition.expression"].details).toContain("{{ }}");
  });

  it("renders every id into the AI markdown", () => {
    const md = renderFieldHelpMarkdown();
    for (const id of Object.keys(AUTOMATION_FIELD_HELP)) {
      expect(md).toContain(`\`${id}\``);
    }
  });
});
