import { describe, expect, test } from "bun:test";
import {
  EMPTY_SKILL_DRAFT,
  skillDraftIssues,
  skillInput,
  skillTargetLabel,
} from "./skill-editor.logic";

const draft = { ...EMPTY_SKILL_DRAFT, name: " Commander ", description: "Runs the incident" };

describe("skillInput", () => {
  test("an emptied text is cleared on edit and left out on create", () => {
    expect(skillInput({ draft, mode: "edit" })).toMatchObject({
      name: "Commander",
      systemPrompt: "",
      promptTemplate: "",
    });
    expect(skillInput({ draft, mode: "create" }).systemPrompt).toBeUndefined();
  });
});

describe("skillDraftIssues", () => {
  test("names every missing field with the field to jump to", () => {
    expect(
      skillDraftIssues({ draft: { ...EMPTY_SKILL_DRAFT, targets: [] } }).map((i) => i.anchor),
    ).toEqual(["skill-name", "skill-description", "skill-targets"]);
    expect(skillDraftIssues({ draft })).toEqual([]);
  });
});

test("a target of a later version keeps its id", () => {
  expect(skillTargetLabel({ target: "ai_analyze" })).toBe("AI analysis step");
  expect(skillTargetLabel({ target: "voice" })).toBe("voice");
});
