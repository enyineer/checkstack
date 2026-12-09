import type { AccessRule, ResourceType } from "./access-utils";
import { resolveProcedureGate } from "./procedure-gate";
import type { SettingsGate } from "./settings";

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
  gate: SettingsGate;
  into: ChangeRequirements;
}): void {
  if (gate.accessRule) into.rules.push(gate.accessRule);
  if (gate.anyAccessRule) into.rules.push(...gate.anyAccessRule);
  if (gate.manageCapability) into.teamCapability = true;
  if (gate.managesAnyTeam) into.managesTeam = true;
  if (gate.procedure) {
    const meta = gate.procedure["~orpc"].meta;
    if (meta.access.length > 0) {
      const resolved = resolveProcedureGate({ procedure: gate.procedure });
      into.rules.push(resolved.accessRule);
      if (resolved.kind !== "global") into.teamCapability = true;
    }
  }
}

function renderRequirements({
  rules,
  teamCapability,
  managesTeam,
}: ChangeRequirements): string {
  const actions = [
    ...new Set(rules.map((rule) => describeAccessRuleAction({ rule }))),
  ];
  if (managesTeam) actions.push("manage a team");
  const who =
    actions.length === 0
      ? "Only administrators can change this."
      : `Only people who can ${actions.join(" or ")} can change this.`;
  const ask = teamCapability || managesTeam
    ? "Ask an admin or the team that owns it."
    : "Ask an admin.";
  return `${who} ${ask}`;
}

/** The line for a settings page or section, from its gates (a union: any gate admits). */
export function describeWhoCanChange({
  gates,
}: {
  gates: readonly SettingsGate[];
}): string {
  const into: ChangeRequirements = {
    rules: [],
    teamCapability: false,
    managesTeam: false,
  };
  for (const gate of gates) requirementsOfGate({ gate, into });
  return renderRequirements(into);
}

/** The line for a guarded route (`accessRule` plus an optional `manageCapability`). */
export function describeWhoCanChangeRoute({
  accessRule,
  manageCapability,
}: {
  accessRule?: AccessRule;
  manageCapability?: { objectType: ResourceType; parentType?: ResourceType };
}): string {
  return describeWhoCanChange({
    gates: [{ ...(accessRule ? { accessRule } : {}), manageCapability }],
  });
}

