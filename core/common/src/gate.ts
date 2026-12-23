import { pluginError } from "./plugin-errors";
import {
  isAccessRuleSatisfied,
  teamActionForLevel,
  type AccessRule,
  type TeamAccessAction,
} from "./access-utils";
import {
  resolveProcedureGate,
  type ProcedureGate,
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
 *    procedure - when their team holds a role on an object of the type that is
 *    strong enough for the rule's level (a Viewer passes a `read` gate, a
 *    Responder an `operate` gate), or may create the type. Prefer it whenever the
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
   * The qualified resource types the caller's teams hold a grant on, per level
   * (`auth.myTeamGrantTypes`). Build one with {@link teamGrantTypes}.
   */
  teamGrants: TeamGrantTypes;
}

/**
 * How strong a team grant on a TYPE is: a role on at least one object of it
 * that satisfies `read` / `operate` / `manage`, or the `create` capability
 * (a `creator` grant, which covers no existing object).
 */
export type TeamGrantLevel = TeamAccessAction | "create";

export type TeamGrantTypes = Readonly<
  Record<TeamGrantLevel, ReadonlySet<string>>
>;

/** A caller whose teams hold nothing (or who has no team). */
export const NO_TEAM_GRANTS: TeamGrantTypes = {
  read: new Set(),
  operate: new Set(),
  manage: new Set(),
  create: new Set(),
};

/**
 * Team grants by level, with the weaker levels filled in: a team Editor
 * (`manage`) of a type also operates and reads it.
 */
export function teamGrantTypes({
  read = [],
  operate = [],
  manage = [],
  create = [],
}: Partial<Record<TeamGrantLevel, Iterable<string>>>): TeamGrantTypes {
  const manageSet = new Set(manage);
  const operateSet = new Set([...manageSet, ...operate]);
  return {
    read: new Set([...operateSet, ...read]),
    operate: operateSet,
    manage: manageSet,
    create: new Set(create),
  };
}

/** One team grant that satisfies a gate: `level` on any object of `type`. */
export interface TeamGrantNeed {
  type: string;
  level: TeamGrantLevel;
}

/**
 * The team grants that open the SURFACE of a procedure, any one of which is
 * enough: the same levels the backend checks when the procedure is called.
 * A `creator` grant also opens the surfaces of its own type, because that is
 * where the first object is created.
 */
function surfaceNeeds({ gate }: { gate: ProcedureGate }): TeamGrantNeed[] {
  switch (gate.kind) {
    case "global":
    // Decided from both halves in `procedureGateSatisfied`.
    // falls through
    case "parentScope": {
      return [];
    }
    case "create": {
      return [
        { type: gate.objectType, level: "create" },
        ...(gate.parentType
          ? [{ type: gate.parentType, level: gate.parentAction ?? "manage" }]
          : []),
        ...(gate.alsoAcceptCreatorOf ?? []).map((type) => ({
          type,
          level: "create" as const,
        })),
      ];
    }
    case "recordScoped": {
      return [{ type: gate.objectType, level: gate.action }];
    }
    default: {
      return [
        { type: gate.objectType, level: gate.action },
        { type: gate.objectType, level: "create" },
      ];
    }
  }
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
  const holdsRule = (rule: AccessRule | undefined): boolean =>
    rule !== undefined && isAccessRuleSatisfied(principal.accessRules, rule);
  const holdsGrant = ({ type, level }: TeamGrantNeed): boolean =>
    principal.teamGrants[level].has(type);
  if (gate.kind === "parentScope") {
    // BOTH halves: the procedure's own rule and access to the parent, each held
    // globally or through a role on a parent object.
    const own =
      holdsRule(gate.accessRule) ||
      holdsGrant({ type: gate.objectType, level: gate.action });
    const parent =
      holdsRule(gate.parent?.accessRule) ||
      holdsGrant({
        type: gate.objectType,
        level: gate.parent?.action ?? gate.action,
      });
    return own && parent;
  }
  if (holdsRule(gate.accessRule) || holdsRule(gate.parentAccessRule)) return true;
  return surfaceNeeds({ gate }).some((need) => holdsGrant(need));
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
 * PURE: may the caller reach SOME object of a type at the rule's level? The
 * rule held globally, a role strong enough for its level on any object of the
 * type (or of its parent type), or the capability to create one. For a surface
 * no single procedure stands for; prefer a `{ procedure }` gate.
 */
export function canAccessType({
  accessRule,
  objectType,
  parentType,
  principal,
}: {
  accessRule: AccessRule;
  objectType: string;
  parentType?: string;
  principal: GatePrincipal;
}): boolean {
  if (isAccessRuleSatisfied(principal.accessRules, accessRule)) return true;
  if (!principal.isAuthenticated) return false;
  const level = teamActionForLevel({ level: accessRule.level });
  return [objectType, parentType].some(
    (type) =>
      type !== undefined &&
      (principal.teamGrants[level].has(type) ||
        principal.teamGrants.create.has(type)),
  );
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
 * Every team grant (type and level) that can matter to a gate. A surface that
 * looks the facts up one by one (the command backend) asks for exactly these.
 */
export function gateTeamNeeds({ gate }: { gate: Gate }): TeamGrantNeed[] {
  const needs = new Map<string, TeamGrantNeed>();
  const add = (need: TeamGrantNeed) => needs.set(`${need.level}:${need.type}`, need);
  for (const procedure of gateProcedures({ gate })) {
    const resolved = resolveProcedureGate({ procedure });
    if (resolved.kind === "noRule") continue;
    if (resolved.kind === "parentScope") {
      add({ type: resolved.objectType, level: resolved.action });
      add({
        type: resolved.objectType,
        level: resolved.parent?.action ?? resolved.action,
      });
      continue;
    }
    for (const need of surfaceNeeds({ gate: resolved })) add(need);
  }
  return [...needs.values()];
}

/** The qualified resource types whose team grants can satisfy a gate. */
export function gateTeamTypes({ gate }: { gate: Gate }): string[] {
  return [...new Set(gateTeamNeeds({ gate }).map((need) => need.type))];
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
