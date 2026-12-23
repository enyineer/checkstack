import type { AccessRule } from "./access-utils";
import { gateLeaves, type Gate } from "./gate";
import { resolveProcedureGate } from "./procedure-gate";

/**
 * What a closed page says: which right opens it, and who can give it. DERIVED
 * from the same gate the page is closed by, never written per page.
 */

const LEVEL_VERB: Record<string, string> = {
  read: "view",
  operate: "operate",
  manage: "manage",
};

function resourceNoun({ rule }: { rule: AccessRule }): string {
  return rule.resourceLabelPlural.replaceAll(/[-_]/g, " ").toLowerCase();
}

/** "manage secrets": the level verb plus the rule's resource noun. */
export function describeAccessRuleAction({
  rule,
}: {
  rule: AccessRule;
}): string {
  return `${LEVEL_VERB[rule.level] ?? rule.level} ${resourceNoun({ rule })}`;
}

interface GateRequirements {
  rules: AccessRule[];
  /** A team grant (not only a global rule) admits someone. */
  teamCapability: boolean;
  managesTeam: boolean;
  inTeam: boolean;
  signedIn: boolean;
}

function requirementsOfGate({ gate }: { gate: Gate }): GateRequirements {
  const found: GateRequirements = {
    rules: [],
    teamCapability: false,
    managesTeam: false,
    inTeam: false,
    signedIn: false,
  };
  for (const leaf of gateLeaves({ gate })) {
    if ("anyRule" in leaf) found.rules.push(...leaf.anyRule);
    if ("managesAnyTeam" in leaf) found.managesTeam = true;
    if ("inAnyTeam" in leaf) found.inTeam = true;
    if ("signedIn" in leaf) found.signedIn = true;
    if ("procedure" in leaf) {
      const resolved = resolveProcedureGate({ procedure: leaf.procedure });
      if (resolved.kind !== "noRule") {
        found.rules.push(resolved.accessRule);
        if (resolved.kind !== "global") found.teamCapability = true;
      }
    }
  }
  return found;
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

/** The two sentences of a closed page. */
export interface ClosedPageText {
  /** "You need the right to manage secrets to open this page." */
  reason: string;
  /** "Ask an administrator." */
  ask: string;
}

/**
 * Why a page or section is closed and who can open it, from its gate. A page is
 * a union of its sections, so pass `{ any: [...] }` for it. The ONE place for
 * this text: `AccessDenied` takes both sentences.
 */
export function describeWhoCanOpen({ gate }: { gate: Gate }): ClosedPageText {
  const { rules, teamCapability, managesTeam, inTeam, signedIn } =
    requirementsOfGate({ gate });
  const phrases = actionPhrases({ rules });
  const ask =
    teamCapability || managesTeam
      ? "Ask an administrator or the team that owns it."
      : "Ask an administrator.";
  if (phrases.length > 0) {
    const orTeam = managesTeam ? ", or manage a team," : "";
    return {
      reason: `You need the right to ${joinOr(phrases)}${orTeam} to open this page.`,
      ask,
    };
  }
  if (managesTeam) {
    return { reason: "You need to manage a team to open this page.", ask };
  }
  if (inTeam) {
    return { reason: "You need to be in a team to open this page.", ask };
  }
  if (signedIn) return { reason: "You need to sign in to open this page.", ask };
  return { reason: "Only administrators can open this page.", ask };
}
