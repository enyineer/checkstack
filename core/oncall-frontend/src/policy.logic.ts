import type {
  EscalationLevelInput,
  EscalationPolicy,
  EscalationTarget,
} from "@checkstack/oncall-common";
import { countLabel, requiredMessage } from "@checkstack/common";

export type PolicySectionId = "general" | "levels";

export interface LevelDraft {
  key: string;
  timeoutMinutes: number;
  targets: EscalationTarget[];
  callFlowId: string | null;
}

export interface PolicyDraft {
  name: string;
  description: string;
  repeatCount: number;
  ownerTeamId: string | null;
  levels: LevelDraft[];
}

export const policyFieldAnchors = {
  name: "ep-name",
  levels: "ep-levels",
  level: (key: string) => `ep-level-${key}`,
} as const;

export const DEFAULT_LEVEL_TIMEOUT_MINUTES = 15;

let levelCounter = 0;

export function newLevelDraft(): LevelDraft {
  return {
    key: `new-${++levelCounter}`,
    timeoutMinutes: DEFAULT_LEVEL_TIMEOUT_MINUTES,
    targets: [],
    callFlowId: null,
  };
}

export function newPolicyDraft(): PolicyDraft {
  return {
    name: "",
    description: "",
    repeatCount: 0,
    ownerTeamId: null,
    levels: [newLevelDraft()],
  };
}

export function draftFromPolicy({
  policy,
}: {
  policy: EscalationPolicy;
}): PolicyDraft {
  return {
    name: policy.name,
    description: policy.description ?? "",
    repeatCount: policy.repeatCount,
    ownerTeamId: null,
    levels: policy.levels
      .toSorted((a, b) => a.position - b.position)
      .map((level) => ({
        key: level.id,
        timeoutMinutes: level.timeoutMinutes,
        targets: level.targets.map((t) => ({ ...t })),
        callFlowId: level.callFlowId,
      })),
  };
}

export function levelInputsFromDraft({
  draft,
}: {
  draft: PolicyDraft;
}): EscalationLevelInput[] {
  return draft.levels.map((level) => ({
    timeoutMinutes: level.timeoutMinutes,
    targets: level.targets,
    callFlowId: level.callFlowId,
  }));
}

export interface PolicyErrors {
  name?: string;
  levels?: string;
  level: Record<string, string>;
}

export function derivePolicyErrors({
  draft,
}: {
  draft: PolicyDraft;
}): PolicyErrors {
  const errors: PolicyErrors = { level: {} };
  if (draft.name.trim() === "") errors.name = requiredMessage({ field: "name" });
  if (draft.levels.length === 0) errors.levels = "Add at least one level.";
  for (const [index, level] of draft.levels.entries()) {
    if (level.targets.length === 0) {
      errors.level[level.key] =
        `Level ${index + 1} needs someone to reach: a schedule, a person or a team.`;
    } else if (
      !Number.isInteger(level.timeoutMinutes) ||
      level.timeoutMinutes < 1 ||
      level.timeoutMinutes > 1440
    ) {
      errors.level[level.key] =
        `Level ${index + 1} needs a wait of 1 to 1440 minutes.`;
    } else if (
      new Set(level.targets.map((t) => `${t.kind}:${t.id}`)).size !==
      level.targets.length
    ) {
      errors.level[level.key] =
        `Level ${index + 1} lists the same target twice.`;
    }
  }
  return errors;
}

export interface PolicyIssue {
  section: PolicySectionId;
  anchor: string;
  message: string;
}

export function policyIssues({
  errors,
  draft,
}: {
  errors: PolicyErrors;
  draft: PolicyDraft;
}): PolicyIssue[] {
  const issues: PolicyIssue[] = [];
  if (errors.name) {
    issues.push({
      section: "general",
      anchor: policyFieldAnchors.name,
      message: errors.name,
    });
  }
  if (errors.levels) {
    issues.push({
      section: "levels",
      anchor: policyFieldAnchors.levels,
      message: errors.levels,
    });
  }
  for (const level of draft.levels) {
    const message = errors.level[level.key];
    if (message) {
      issues.push({
        section: "levels",
        anchor: policyFieldAnchors.level(level.key),
        message,
      });
    }
  }
  return issues;
}

export function isPolicyDraftDirty({
  draft,
  baseline,
}: {
  draft: PolicyDraft;
  baseline: PolicyDraft;
}): boolean {
  return JSON.stringify(draft) !== JSON.stringify(baseline);
}

/** Total minutes before the chain gives up, including repeats. */
export function chainDurationMinutes({
  draft,
}: {
  draft: PolicyDraft;
}): number {
  const once = draft.levels.reduce((sum, l) => sum + l.timeoutMinutes, 0);
  return once * (draft.repeatCount + 1);
}

/** "Alice, then Platform rotation after 15 minutes ..." for the summary line. */
export function describeChain({ draft }: { draft: PolicyDraft }): string {
  const levels = draft.levels.length;
  const minutes = chainDurationMinutes({ draft });
  const repeat =
    draft.repeatCount === 0
      ? ""
      : `, repeated ${draft.repeatCount === 1 ? "once" : countLabel({ count: draft.repeatCount, singular: "time" })}`;
  return `${levels} ${levels === 1 ? "level" : "levels"}${repeat}, up to ${minutes} minutes`;
}

export const TARGET_KIND_LABELS = {
  schedule: "Schedule",
  user: "Person",
  team: "Team",
} as const;
