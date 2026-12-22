import { pluginError } from "./plugin-errors";
import { isAccessRuleSatisfied, type AccessRule } from "./access-utils";
import {
  resolveProcedureGate,
  type ProcedureGateKind,
  type ProcedureWithMeta,
} from "./procedure-gate";

/**
 * The ONE visibility gate of the app: who may reach a route, see its sidebar
 * entry, open a settings page or section, and find it in the command palette.
 *
 * A gate is DATA. Every clause reads only facts about the caller (signed in,
 * granted rules, team membership, team grants), so the shell, the palette, the
 * command backend, AI tools and the docs all evaluate the same value with
 * {@link evaluateGate} without running any plugin code. There is no function
 * form: a visibility predicate that cannot be written as a clause below does
 * not exist.
 *
 *  - `{ procedure }` derives the gate from a CONTRACT procedure: its access
 *    rule AND how the backend scopes it to instances (`instanceAccess`). A
 *    caller passes when they hold the rule, or - for a team-scopable
 *    procedure - a team grant on the type it touches. Prefer it whenever the
 *    surface calls a procedure of a team-scopable type (`.claude/rules/rlac.md`).
 *  - `{ signedIn: true }` any signed-in caller (personal pages).
 *  - `{ anyRule }` holds at least one of these global rules.
 *  - `{ managesAnyTeam: true }` signed in and managing at least one team.
 *  - `{ inAnyTeam: true }` signed in and a member or manager of a team.
 *  - `{ public: true }` everyone, signed in or not.
 *  - `{ all }` / `{ any }` combine gates (AND / OR).
 */
export type Gate =
  | { procedure: ProcedureWithMeta }
  | { signedIn: true }
  | { anyRule: readonly AccessRule[] }
  | { managesAnyTeam: true }
  | { inAnyTeam: true }
  | { public: true }
  | { all: readonly Gate[] }
  | { any: readonly Gate[] };

/** The caller facts a gate is evaluated against. */
export interface GatePrincipal {
  isAuthenticated: boolean;
  /** Fully-qualified granted access-rule ids (`*` for admins). */
  accessRules: readonly string[];
  isInAnyTeam: boolean;
  /** The caller is a manager of at least one team (not just a member). */
  managesAnyTeam: boolean;
  /**
   * Qualified resource types the caller can create or manage through a team
   * grant (the `auth.myManageableTypes` result).
   */
  manageableTypes: ReadonlySet<string>;
}

/** A gate that admits everyone (open pages and sign-in flows). */
export const PUBLIC_GATE: Gate = { public: true };

/** A gate that admits every signed-in caller. */
export const SIGNED_IN_GATE: Gate = { signedIn: true };

function procedureGateSatisfied({
  procedure,
  principal,
}: {
  procedure: ProcedureWithMeta;
  principal: GatePrincipal;
}): boolean {
  const meta = procedure["~orpc"].meta;
  const needsAuth =
    meta.userType !== "public" && meta.userType !== "anonymous";
  if (needsAuth && !principal.isAuthenticated) return false;
  const gate = resolveProcedureGate({ procedure });
  // A procedure with no rule is reachable by every caller its userType admits
  // (e.g. a self-service, user-scoped read).
  if (gate.kind === "noRule") return true;
  const ruleHeld =
    isAccessRuleSatisfied(principal.accessRules, gate.accessRule) ||
    (gate.parentAccessRule !== undefined &&
      isAccessRuleSatisfied(principal.accessRules, gate.parentAccessRule));
  if (ruleHeld) return true;
  if (gate.kind === "global") return false;
  // Every team-scoped mode (idParam, create, type-scoped, open) reveals the
  // surface to a caller holding a team grant on the type (or its parent).
  if (principal.manageableTypes.has(gate.objectType)) return true;
  if (gate.parentType && principal.manageableTypes.has(gate.parentType)) {
    return true;
  }
  return (gate.alsoAcceptCreatorOf ?? []).some((type) =>
    principal.manageableTypes.has(type),
  );
}

/**
 * PURE: is a gate satisfied for this caller? The single evaluator behind the
 * route guard, the sidebar, the settings landing and shell, and the command
 * palette (frontend) and `command.findSettings` (backend).
 */
export function evaluateGate({
  gate,
  principal,
}: {
  gate: Gate;
  principal: GatePrincipal;
}): boolean {
  if ("public" in gate) return true;
  if ("signedIn" in gate) return principal.isAuthenticated;
  if ("managesAnyTeam" in gate) {
    return principal.isAuthenticated && principal.managesAnyTeam;
  }
  if ("inAnyTeam" in gate) {
    return principal.isAuthenticated && principal.isInAnyTeam;
  }
  if ("anyRule" in gate) {
    return gate.anyRule.some((rule) =>
      isAccessRuleSatisfied(principal.accessRules, rule),
    );
  }
  if ("procedure" in gate) {
    return procedureGateSatisfied({ procedure: gate.procedure, principal });
  }
  if ("all" in gate) {
    return gate.all.every((child) => evaluateGate({ gate: child, principal }));
  }
  return gate.any.some((child) => evaluateGate({ gate: child, principal }));
}

/**
 * Throws when a gate is malformed: an empty `all` / `any` / `anyRule`, which
 * would silently admit nobody (or, for `all`, everybody).
 */
export function assertValidGate({
  gate,
  where,
}: {
  gate: Gate;
  where: string;
}): void {
  if ("all" in gate || "any" in gate) {
    const children = "all" in gate ? gate.all : gate.any;
    if (children.length === 0) {
      throw pluginError({ code: "CSP311", message: `${where}: an empty { ${"all" in gate ? "all" : "any"} } gate is not allowed.` });
    }
    for (const child of children) assertValidGate({ gate: child, where });
    return;
  }
  if ("anyRule" in gate && gate.anyRule.length === 0) {
    throw pluginError({ code: "CSP311", message: `${where}: { anyRule: [] } names no rule.` });
  }
}

/** Every leaf gate of a (possibly nested) gate, in declaration order. */
export function gateLeaves({ gate }: { gate: Gate }): Exclude<
  Gate,
  { all: readonly Gate[] } | { any: readonly Gate[] }
>[] {
  if ("all" in gate) return gate.all.flatMap((child) => gateLeaves({ gate: child }));
  if ("any" in gate) return gate.any.flatMap((child) => gateLeaves({ gate: child }));
  return [gate];
}

/** The contract procedures a gate derives from. */
export function gateProcedures({
  gate,
}: {
  gate: Gate;
}): ProcedureWithMeta[] {
  return gateLeaves({ gate }).flatMap((leaf) =>
    "procedure" in leaf ? [leaf.procedure] : [],
  );
}

/** The global rules a gate names, directly or through its procedures. */
export function gateRules({ gate }: { gate: Gate }): AccessRule[] {
  const rules: AccessRule[] = [];
  for (const leaf of gateLeaves({ gate })) {
    if ("anyRule" in leaf) rules.push(...leaf.anyRule);
    if ("procedure" in leaf) {
      const resolved = resolveProcedureGate({ procedure: leaf.procedure });
      if (resolved.kind !== "noRule") rules.push(resolved.accessRule);
    }
  }
  return rules;
}

/** True when any clause of the gate is `{ managesAnyTeam: true }`. */
export function gateNamesTeamManagers({ gate }: { gate: Gate }): boolean {
  return gateLeaves({ gate }).some((leaf) => "managesAnyTeam" in leaf);
}

/**
 * Qualified resource types whose team grants can satisfy a gate: for each
 * team-scoped procedure its type, parent type and sibling creator types. The
 * caller facts a surface needs to fetch (`auth.myManageableTypes`) are needed
 * only when this is non-empty.
 */
export function gateTeamTypes({ gate }: { gate: Gate }): string[] {
  const types = new Set<string>();
  for (const procedure of gateProcedures({ gate })) {
    const resolved = resolveProcedureGate({ procedure });
    if (resolved.kind === "noRule" || resolved.kind === "global") continue;
    types.add(resolved.objectType);
    if (resolved.parentType) types.add(resolved.parentType);
    for (const sibling of resolved.alsoAcceptCreatorOf ?? []) types.add(sibling);
  }
  return [...types];
}

/** True when a gate needs the caller's team grants to be evaluated. */
export function gateNeedsTeamFacts({ gate }: { gate: Gate }): boolean {
  return gateTeamTypes({ gate }).length > 0;
}

/**
 * The serializable form of a gate: what docs, AI tools and `doctor` read
 * without loading plugin code. A procedure is named by the rules and scoping
 * its contract declares.
 */
export type GateData =
  | {
      procedure: {
        rules: string[];
        mode: ProcedureGateKind;
        /** Qualified resource type the team grants are keyed on. */
        resourceType?: string;
        parentType?: string;
        userType: string;
      };
    }
  | { signedIn: true }
  | { anyRule: string[] }
  | { managesAnyTeam: true }
  | { inAnyTeam: true }
  | { public: true }
  | { all: GateData[] }
  | { any: GateData[] };

/** The qualified id (`<plugin>.<resource>.<level>`) of a rule. */
export function qualifiedRuleId({ rule }: { rule: AccessRule }): string {
  return `${rule.pluginId}.${rule.id}`;
}

/** Turn a gate into plain JSON data (no functions, no contract objects). */
export function gateToData({ gate }: { gate: Gate }): GateData {
  if ("all" in gate) {
    return { all: gate.all.map((child) => gateToData({ gate: child })) };
  }
  if ("any" in gate) {
    return { any: gate.any.map((child) => gateToData({ gate: child })) };
  }
  if ("anyRule" in gate) {
    return { anyRule: gate.anyRule.map((rule) => qualifiedRuleId({ rule })) };
  }
  if ("procedure" in gate) {
    const meta = gate.procedure["~orpc"].meta;
    const resolved = resolveProcedureGate({ procedure: gate.procedure });
    if (resolved.kind === "noRule") {
      return {
        procedure: { rules: [], mode: "global", userType: meta.userType },
      };
    }
    return {
      procedure: {
        rules: meta.access.map((rule) => qualifiedRuleId({ rule })),
        mode: resolved.kind,
        ...(resolved.kind === "global" ? {} : { resourceType: resolved.objectType }),
        ...(resolved.parentType === undefined
          ? {}
          : { parentType: resolved.parentType }),
        userType: meta.userType,
      },
    };
  }
  return gate;
}
