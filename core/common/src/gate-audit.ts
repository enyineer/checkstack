import { qualifyResourceType } from "./types";
import { gateLeaves, gateProcedures, qualifiedRuleId, type Gate } from "./gate";
import { resolveProcedureGate } from "./procedure-gate";

/**
 * Registry assertions over gates (pure; run by `bun run check:manage-capabilities`
 * over the real routes and settings descriptors). The `Gate` TYPE already makes
 * the old drift classes unrepresentable (a capability with the wrong
 * `objectType`, a nav entry that disagrees with its route); what is left are
 * facts only the backend contracts know.
 */

/** A gate that names a team-scopable manage rule without a team capability. */
export interface GateCapabilityGap {
  /** Qualified id of the rule. */
  rule: string;
  /** The team-scopable type the rule resolves to. */
  type: string;
  message: string;
}

/**
 * A `{ anyRule }` clause on a `manage` rule whose resource type the backend
 * team-scopes admits global holders only: a team-scoped manager (a team grant,
 * no global rule) would never reach the surface. The fix is a `{ procedure }`
 * clause for the procedure the surface writes with: it derives the team
 * capability from the contract.
 *
 * A gate is clean when each such rule's type is also covered by a procedure
 * clause of the same gate (its object, parent or sibling-creator type).
 */
export function auditGateCapabilities({
  gate,
  teamScopableTypes,
  where,
}: {
  gate: Gate;
  teamScopableTypes: ReadonlySet<string>;
  where: string;
}): GateCapabilityGap[] {
  const covered = new Set<string>();
  for (const procedure of gateProcedures({ gate })) {
    if (procedure["~orpc"].meta.access.length === 0) continue;
    const resolved = resolveProcedureGate({ procedure });
    if (resolved.kind === "global") continue;
    covered.add(resolved.objectType);
    if (resolved.parentType) covered.add(resolved.parentType);
    for (const sibling of resolved.alsoAcceptCreatorOf ?? []) covered.add(sibling);
  }
  const gaps: GateCapabilityGap[] = [];
  for (const leaf of gateLeaves({ gate })) {
    if (!("anyRule" in leaf)) continue;
    for (const rule of leaf.anyRule) {
      if (rule.level !== "manage") continue;
      const type = qualifyResourceType(rule.pluginId, rule.resource);
      if (!teamScopableTypes.has(type) || covered.has(type)) continue;
      gaps.push({
        rule: qualifiedRuleId({ rule }),
        type,
        message: `${where} is gated on the team-scopable manage rule "${qualifiedRuleId({ rule })}" (${type}) with { anyRule }, so team-scoped managers never see it. Gate on { procedure: <the contract procedure the surface writes with> }: it derives the team capability.`,
      });
    }
  }
  return gaps;
}

/**
 * Problems of a gate that must reveal a surface only to people who can CHANGE
 * something (Organization and Platform settings): any clause that would show it
 * to a read-only caller. Empty when the gate is fine.
 */
export function auditChangeLevelGate({ gate }: { gate: Gate }): string[] {
  const problems: string[] = [];
  for (const leaf of gateLeaves({ gate })) {
    if ("anyRule" in leaf) {
      for (const rule of leaf.anyRule) {
        if (rule.level === "read") {
          problems.push(
            `gated on the read-level rule "${qualifiedRuleId({ rule })}"`,
          );
        }
      }
    } else if ("procedure" in leaf) {
      const meta = leaf.procedure["~orpc"].meta;
      if (meta.access.length === 0) {
        problems.push(
          "gated on a procedure with no access rule (open to everyone)",
        );
      } else {
        const resolved = resolveProcedureGate({ procedure: leaf.procedure });
        if (resolved.accessRule.level === "read") {
          problems.push(
            `gated on a procedure whose rule "${qualifiedRuleId({ rule: resolved.accessRule })}" is read-level`,
          );
        }
      }
    } else if ("inAnyTeam" in leaf) {
      problems.push("gated on team membership (inAnyTeam)");
    } else if ("signedIn" in leaf) {
      problems.push("gated on signedIn");
    } else if ("public" in leaf) {
      problems.push("gated on public");
    }
  }
  return problems;
}
