import { requiredMessage } from "@checkstack/common";
import type { AiSkill, AiSkillTarget, CreateSkillInput } from "@checkstack/ai-common";

/** Where a skill is offered, in the words of the screens it shows up on. */
export const SKILL_TARGETS: ReadonlyArray<{
  value: AiSkillTarget;
  label: string;
  description: string;
}> = [
  {
    value: "chat",
    label: "Assistant",
    description: "People pick it next to the message box.",
  },
  {
    value: "ai_analyze",
    label: "AI analysis step",
    description: "Automations use it in the step that asks an AI.",
  },
];

/** The name of a target; a target of a later version keeps its id. */
export function skillTargetLabel({ target }: { target: AiSkillTarget }): string {
  return SKILL_TARGETS.find((entry) => entry.value === target)?.label ?? target;
}

export interface SkillDraft {
  name: string;
  description: string;
  targets: AiSkillTarget[];
  systemPrompt: string;
  promptTemplate: string;
}

export const EMPTY_SKILL_DRAFT: SkillDraft = {
  name: "",
  description: "",
  targets: ["chat"],
  systemPrompt: "",
  promptTemplate: "",
};

/** DOM ids of the fields the save bar jumps to. */
export const SKILL_ANCHORS = {
  name: "skill-name",
  description: "skill-description",
  targets: "skill-targets",
} as const;

export function skillDraftFrom({ skill }: { skill: AiSkill }): SkillDraft {
  return {
    name: skill.name,
    description: skill.description,
    targets: skill.targets,
    systemPrompt: skill.systemPrompt ?? "",
    promptTemplate: skill.promptTemplate ?? "",
  };
}

/**
 * What is saved. An update sends an emptied text as `""`: leaving it out would
 * mean "keep the old one".
 */
export function skillInput({
  draft,
  mode,
}: {
  draft: SkillDraft;
  mode: "create" | "edit";
}): CreateSkillInput {
  const text = (value: string) =>
    value.trim() || (mode === "edit" ? "" : undefined);
  return {
    name: draft.name.trim(),
    description: draft.description.trim(),
    targets: draft.targets,
    systemPrompt: text(draft.systemPrompt),
    promptTemplate: text(draft.promptTemplate),
  };
}

export type SkillSectionId = "basics" | "texts";

export interface SkillIssue {
  anchor: string;
  message: string;
  section: SkillSectionId;
}

export function skillDraftIssues({ draft }: { draft: SkillDraft }): SkillIssue[] {
  const issues: SkillIssue[] = [];
  if (!draft.name.trim()) {
    issues.push({
      anchor: SKILL_ANCHORS.name,
      section: "basics",
      message: requiredMessage({ field: "name" }),
    });
  }
  if (!draft.description.trim()) {
    issues.push({
      anchor: SKILL_ANCHORS.description,
      section: "basics",
      message: "Describe what this skill is for.",
    });
  }
  if (draft.targets.length === 0) {
    issues.push({
      anchor: SKILL_ANCHORS.targets,
      section: "basics",
      message: "Choose at least one place where the skill is offered.",
    });
  }
  return issues;
}
