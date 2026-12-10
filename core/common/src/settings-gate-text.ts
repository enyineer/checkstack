import type { AccessRule } from "./access-utils";
import { gateLeaves, type Gate } from "./gate";
import { resolveProcedureGate } from "./procedure-gate";

/**
 * The "who can change this" line shown on an access-denied settings page or
 * guarded route. It is DERIVED from the same gate the page is hidden by (the
 * manage rule's level and resource noun, plus "the team that owns it" when a
 * team capability also admits someone), never written per page.
 */

const LEVEL_VERB: Record<string, string> = {
  read: "view",
  operate: "operate",
  manage: "manage",
};

function resourceNoun({ rule }: { rule: AccessRule }): string {
  const plural =
    rule.resourceLabelPlural ??
    (rule.resourceLabel
      ? `${rule.resourceLabel}s`
      : rule.resource.endsWith("s")
        ? rule.resource
        : `${rule.resource}s`);
  return plural.replaceAll(/[-_]/g, " ").toLowerCase();
}

/** "manage secrets": the level verb plus the rule's resource noun. */
export function describeAccessRuleAction({
  rule,
}: {
  rule: AccessRule;
}): string {
  return `${LEVEL_VERB[rule.level] ?? rule.level} ${resourceNoun({ rule })}`;
}

interface ChangeRequirements {
  rules: AccessRule[];
  /** A team grant (not only a global rule) admits someone. */
  teamCapability: boolean;
  managesTeam: boolean;
}

function requirementsOfGate({
  gate,
  into,
}: {
  gate: Gate;
  into: ChangeRequirements;
}): void {
  for (const leaf of gateLeaves({ gate })) {
    if ("anyRule" in leaf) into.rules.push(...leaf.anyRule);
    if ("managesAnyTeam" in leaf) into.managesTeam = true;
    if ("procedure" in leaf) {
      const meta = leaf.procedure["~orpc"].meta;
      if (meta.access.length > 0) {
        const resolved = resolveProcedureGate({ procedure: leaf.procedure });
        into.rules.push(resolved.accessRule);
        if (resolved.kind !== "global") into.teamCapability = true;
      }
    }
  }
}

const LEVEL_ORDER: Record<string, number> = { read: 0, operate: 1, manage: 2 };

/** "a", "a or b", "a, b or c". */
function joinOr(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
}

/**
 * Group the admitting rules into readable phrases: one verb per level with its
 * nouns ("manage teams, users or roles"). A noun admitted at two levels keeps
 * only the lower one, since either is enough.
 */
function actionPhrases({ rules }: { rules: readonly AccessRule[] }): string[] {
  const lowest = new Map<string, string>();
  for (const rule of rules) {
    const noun = resourceNoun({ rule });
    const current = lowest.get(noun);
    if (
      current === undefined ||
      (LEVEL_ORDER[rule.level] ?? 9) < (LEVEL_ORDER[current] ?? 9)
    ) {
      lowest.set(noun, rule.level);
    }
  }
  const byLevel = new Map<string, string[]>();
  for (const [noun, level] of lowest) {
    byLevel.set(level, [...(byLevel.get(level) ?? []), noun]);
  }
  return [...byLevel].map(
    ([level, nouns]) => `${LEVEL_VERB[level] ?? level} ${joinOr(nouns)}`,
  );
}

function renderRequirements({
  rules,
  teamCapability,
  managesTeam,
}: ChangeRequirements): string {
  const phrases = actionPhrases({ rules });
  let who: string;
  if (phrases.length === 0 && !managesTeam) {
    who = "Only administrators can change this.";
  } else if (phrases.length === 0) {
    who = "Only team managers can change this.";
  } else {
    const teamClause = managesTeam ? ", or who manage a team," : "";
    who = `Only people who can ${joinOr(phrases)}${teamClause} can change this.`;
  }
  const ask = teamCapability || managesTeam
    ? "Ask an admin or the team that owns it."
    : "Ask an admin.";
  return `${who} ${ask}`;
}

/**
 * The "who can change this" line for a gated surface (a settings page or
 * section, a guarded route), derived from its gate: a page is a union of its
 * sections, so pass `{ any: [...] }` for it.
 */
export function describeWhoCanChange({ gate }: { gate: Gate }): string {
  const into: ChangeRequirements = {
    rules: [],
    teamCapability: false,
    managesTeam: false,
  };
  requirementsOfGate({ gate, into });
  return renderRequirements(into);
}
