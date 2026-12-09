import {
  teamActionForLevel,
  type AccessRule,
  type TeamAccessAction,
} from "./access-utils";
import type { ProcedureMetadata } from "./types";
import { qualifyResourceType } from "./types";

/**
 * Frontend authorization gating DERIVED from a procedure's contract metadata.
 *
 * The backend contract already declares, per procedure, BOTH the access rule
 * (`access`) AND how that rule is scoped to instances (`instanceAccess`). The
 * frontend gate is the client-side mirror of exactly that declaration - which,
 * until now, every call site RE-ENCODED by hand (reading "this proc is idParam"
 * and manually picking `useResourceAccess`, etc.). That hand-mapping is the
 * source of the "global-only team-grant" drift class: nothing enforced that the
 * hook a page picked matched the mode the contract declared.
 *
 * `resolveProcedureGate` collapses that mapping into a single pure function:
 * given a contract procedure (and, for per-instance modes, the input about to be
 * sent), it returns the ONE gate the backend will actually enforce. A UI hook
 * (`accessApi.useProcedureAccess`) dispatches on `kind`. Because the mapping is
 * derived, a call site can no longer pick the wrong check.
 *
 * `parentScope` (a for-parent read/write, e.g. "incidents for system X") needs
 * BOTH the procedure's own rule AND access to the parent. The own rule is held
 * globally, OR (real users) by a TEAM grant on the parent at the action the
 * rule's level maps to (a team that can read system S may read S's incidents).
 * The gate carries the own rule as `accessRule`, the parent type as
 * `objectType`, and the parent-access requirement as `parent`.
 */

/**
 * The classified gate the frontend must apply, matching the backend's
 * `autoAuthMiddleware` branches one-to-one.
 */
export type ProcedureGateKind =
  /** `listKey` / `recordKey` / `bulkManage`: results are post-filtered by the
   *  server, so there is no pre-gate - the surface is reachable and shows the
   *  caller's authorized subset. */
  | "open"
  /**
   * `parentScope` + `recordKey` (a bulk read keyed by parent id). The server
   * post-filters the records, but throws FORBIDDEN when the caller holds neither
   * the procedure's own rule globally NOR any team grant on a requested parent
   * at the action the own rule maps to. So the surface is reachable only with
   * the global own rule OR a grant on ANY object of the parent type
   * (`objectType`, at `action`, concrete objects only: a `creator` grant does
   * not count). Lets `useGatedQuery` stay disabled instead of erroring.
   */
  | "recordScoped"
  /** No `instanceAccess`, or `instanceAccess.global`: require the GLOBAL rule. */
  | "global"
  /** `idParam`: per-instance read/manage grant on the resolved resource id. */
  | "idParam"
  /** `create`: create-capability (global manage OR a team creator/parent grant). */
  | "create"
  /** `typeScoped`: the GLOBAL rule OR ANY team grant of the resource type. */
  | "typeScoped"
  /**
   * `parentScope` + `idParam`: the procedure's own rule (global, or a team grant
   * on the parent at `action`) AND access to the parent (`parent`).
   */
  | "parentScope";

/** The resolved, ready-to-check gate for a single procedure call. */
export interface ProcedureGate {
  kind: ProcedureGateKind;
  /**
   * The access rule the global-RBAC check runs against: the procedure's own
   * rule (for a `parentScope` gate too; the parent's rule is in `parent`).
   */
  accessRule: AccessRule;
  /**
   * Qualified resource type the team-grant check keys on (`pluginId.resource`) -
   * the SAME value the backend uses. For a `parentScope` gate this is the PARENT
   * type the check is delegated to.
   */
  objectType: string;
  /**
   * `parentScope` only: the parent-access requirement. The caller needs
   * `parent.action` access to the parent `resourceId`, via the parent's global
   * rule (`parent.accessRule`, a SYNTHETIC rule reconstructed from the parent
   * type + action) or a team grant on it. `action` on the gate itself is the
   * team action that satisfies the procedure's OWN rule.
   */
  parent?: {
    accessRule: AccessRule;
    action: TeamAccessAction;
    resourceId?: string;
  };
  /** Parent qualified type for `create.parent` (create gated by a parent grant). */
  parentType?: string;
  /**
   * For a `create.parent` gate, the SYNTHETIC parent rule the global-RBAC check
   * ORs in (at the create rule's own level, see `parentAction`) - so a caller
   * with that global rule on the PARENT type (e.g. a global system manager
   * creating an incident "for" a system) is offered the create affordance,
   * matching the backend's parent-gated create. Absent for gates with no parent.
   */
  parentAccessRule?: AccessRule;
  /**
   * For a `create.parent` gate, the role the caller needs on the parent: the
   * create rule's own level (`operate` for "respond to incidents", `manage` for
   * configuration). A team Responder on a system may create what an `operate`
   * rule creates for it.
   */
  parentAction?: TeamAccessAction;
  /**
   * For a `create.alsoAcceptCreatorOf` gate, the sibling qualified types whose
   * `creator` capability also authorizes this create. Passed to the `canCreate`
   * query so the team-side verdict matches the backend sibling gate.
   */
  alsoAcceptCreatorOf?: string[];
  /** The access level the check runs at (`read` / `operate` / `manage`). */
  action: TeamAccessAction;
  /**
   * Resolved resource id for `idParam` (or the parent id, for a `parentScope`
   * gate normalized to `idParam`), pulled from the call input via the contract's
   * declared path. `undefined` when the input did not carry it (e.g. gating a
   * control before an id exists).
   */
  resourceId?: string;
}

/** A contract procedure carries its `ProcedureMetadata` under oRPC's `~orpc.meta`. */
export interface ProcedureWithMeta {
  readonly "~orpc": { readonly meta: ProcedureMetadata };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Resolve a dot-notation path (e.g. `"params.systemId"`) against the input. */
function getByPath(input: unknown, path: string): unknown {
  let current: unknown = input;
  for (const key of path.split(".")) {
    if (!isRecord(current)) return undefined;
    current = current[key];
  }
  return current;
}

function resolvedId(input: unknown, path: string): string | undefined {
  const value = getByPath(input, path);
  return typeof value === "string" ? value : undefined;
}

/**
 * Reconstruct the AccessRule for a qualified resource type + level. The global
 * RBAC check reads only `id`/`resource`/`level`/`pluginId`, and the granted rule
 * string it matches is exactly `${qualifiedType}.${level}` - so a synthetic rule
 * split from `pluginId.resource` is faithful (used for `parentScope` and
 * `create.parent`, which reference the parent by qualified type string).
 */
function syntheticRule(
  qualifiedType: string,
  level: TeamAccessAction,
): AccessRule {
  const dot = qualifiedType.indexOf(".");
  const pluginId = dot === -1 ? qualifiedType : qualifiedType.slice(0, dot);
  const resource = dot === -1 ? qualifiedType : qualifiedType.slice(dot + 1);
  return { id: `${resource}.${level}`, resource, pluginId, level, description: "" };
}

/**
 * Derive the frontend gate for a procedure call from its contract metadata.
 *
 * @param procedure - a contract procedure, e.g. `AutomationApi.contract.updateAutomation`
 * @param input - the input about to be sent (needed for `idParam`/`parentScope`
 *   to resolve the resource id); omit for id-less modes (`create`, `typeScoped`).
 */
export function resolveProcedureGate({
  procedure,
  input,
}: {
  procedure: ProcedureWithMeta;
  input?: unknown;
}): ProcedureGate {
  const meta = procedure["~orpc"].meta;
  const rules = meta.access ?? [];
  const accessRule = rules[0];
  if (!accessRule) {
    throw new Error(
      "resolveProcedureGate: procedure declares no access rule to gate on",
    );
  }

  // A contract-level `instanceAccess` override applies to ALL rules (the bulk
  // pattern); otherwise the rule carries its own. Mirrors the backend precedence
  // in `autoAuthMiddleware` (`instanceAccessOverride ?? rule.instanceAccess`).
  const ia = meta.instanceAccess ?? accessRule.instanceAccess;
  const objectType = qualifyResourceType(accessRule.pluginId, accessRule.resource);

  // No instance scoping, or the deliberate global opt-out: pure global-rule gate.
  if (!ia || ia.global === true) {
    return { kind: "global", accessRule, objectType, action: teamActionForLevel({ level: accessRule.level }) };
  }
  // Post-filtered reads/bulk writes: reachable surface, server returns the
  // caller's authorized subset. No client pre-gate.
  if (ia.listKey || ia.recordKey || ia.bulkManage) {
    return { kind: "open", accessRule, objectType, action: teamActionForLevel({ level: accessRule.level }) };
  }
  if (ia.idParam) {
    return {
      kind: "idParam",
      accessRule,
      objectType,
      action: teamActionForLevel({ level: accessRule.level }),
      resourceId: resolvedId(input, ia.idParam),
    };
  }
  if (ia.create) {
    const parentType = ia.create.parent?.resourceType;
    const parentAction = teamActionForLevel({ level: accessRule.level });
    return {
      kind: "create",
      accessRule,
      objectType,
      parentType,
      // A parent-gated create is also authorized by a role satisfying the create
      // rule's level on the parent (global or team). Carry the synthetic parent
      // rule so the global path ORs it in; the team side is covered by the
      // `canCreate` query's parentType + parentAction.
      parentAccessRule: parentType
        ? syntheticRule(parentType, parentAction)
        : undefined,
      parentAction: parentType ? parentAction : undefined,
      // A sibling-gated create is also authorized by a `creator` grant on any of
      // these types; the team side is covered by the `canCreate` query.
      alsoAcceptCreatorOf: ia.create.alsoAcceptCreatorOf,
      action: "manage",
    };
  }
  if (ia.typeScoped) {
    return {
      kind: "typeScoped",
      accessRule,
      objectType,
      action: ia.typeScoped.action ?? teamActionForLevel({ level: accessRule.level }),
    };
  }
  if (ia.parentScope) {
    // Delegated to a PARENT type. The procedure's OWN rule still applies (global,
    // or a team grant on the parent at the rule's level), AND the caller needs
    // `ps.action` access to the parent. The parent grant string the backend
    // checks is exactly `${resourceType}.${action}`, so a SYNTHETIC parent rule
    // reconstructs it (id/resource/level/pluginId are all the global check reads).
    const ps = ia.parentScope;
    const parentAction = ps.action ?? "read";
    const ownTeamAction = teamActionForLevel({ level: accessRule.level });
    // recordKey variant is a post-filter (no single id): the server keeps the
    // records the caller may see, but throws FORBIDDEN when the caller has
    // neither the own rule globally nor any team grant on a parent at the
    // own-rule team action. Mirror that so a gated query never errors.
    if (!ps.idParam) {
      return {
        kind: "recordScoped",
        accessRule,
        objectType: ps.resourceType,
        action: ownTeamAction,
      };
    }
    return {
      kind: "parentScope",
      accessRule,
      objectType: ps.resourceType,
      action: ownTeamAction,
      parent: {
        accessRule: syntheticRule(ps.resourceType, parentAction),
        action: parentAction,
        resourceId: resolvedId(input, ps.idParam),
      },
    };
  }
  // Unknown/empty instanceAccess: fall back to the safe global-rule gate.
  return { kind: "global", accessRule, objectType, action: teamActionForLevel({ level: accessRule.level }) };
}
