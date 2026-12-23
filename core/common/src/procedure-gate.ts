import {
  teamActionForLevel,
  type AccessRule,
  type TeamAccessAction,
} from "./access-utils";
import type { ProcedureMetadataBase } from "./types";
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
 * `parent` (a for-parent read/write, e.g. "incidents for system X") needs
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
  /** `listFilter` / `record` / `bulk`: results are post-filtered by the
   *  server, so there is no pre-gate - the surface is reachable and shows the
   *  caller's authorized subset. */
  | "open"
  /**
   * `parent` + `record` (a bulk read keyed by parent id). The server
   * post-filters the records, but throws FORBIDDEN when the caller holds neither
   * the procedure's own rule globally NOR any team grant on a requested parent
   * at the action the own rule maps to. So the surface is reachable only with
   * the global own rule OR a grant on ANY object of the parent type
   * (`objectType`, at `action`, concrete objects only: a `creator` grant does
   * not count). Lets `useGatedQuery` stay disabled instead of erroring.
   */
  | "recordScoped"
  /** No `instanceAccess`, or `{ by: "global" }`: require the GLOBAL rule. */
  | "global"
  /** `idParam`: per-instance read/manage grant on the resolved resource id. */
  | "idParam"
  /** `create`: create-capability (global manage OR a team creator/parent grant). */
  | "create"
  /** `type-scoped`: the GLOBAL rule OR ANY team grant of the resource type. */
  | "typeScoped"
  /**
   * `parent` + `idParam`: the procedure's own rule (global, or a team grant
   * on the parent at `action`) AND access to the parent (`parent`).
   */
  | "parentScope";

/**
 * A procedure that declares NO access rule: every caller its `userType`
 * admits may call it (e.g. a self-service read, or a read whose authorization
 * is handler-enforced and documented with `accessNote`). There is no rule to
 * resolve a gate from, so it is its own variant: a consumer must narrow on
 * `kind` before it can read `accessRule`, which makes "forgot the rule-less
 * case" a compile error instead of a crashed page (rc.5: the system Checks tab
 * and the guest Home threw "procedure declares no access rule to gate on").
 */
export interface NoRuleGate {
  kind: "noRule";
  /** The procedure's `userType` ("public" / "anonymous" admit guests). */
  userType: string;
}

/** What {@link resolveProcedureGate} returns: a rule gate or the rule-less one. */
export type ResolvedProcedureGate = ProcedureGate | NoRuleGate;

/** True when an authenticated session is required by the procedure's userType. */
export function userTypeNeedsAuth({ userType }: { userType: string | undefined }): boolean {
  return userType !== "public" && userType !== "anonymous";
}

/** The resolved, ready-to-check gate for a single procedure call. */
export interface ProcedureGate {
  kind: ProcedureGateKind;
  /**
   * The access rule the global-RBAC check runs against: the procedure's own
   * rule (for a `parent` gate too; the parent's rule is in `parent`).
   */
  accessRule: AccessRule;
  /**
   * Qualified resource type the team-grant check keys on (`pluginId.resource`) -
   * the SAME value the backend uses. For a `parent` gate this is the PARENT
   * type the check is delegated to.
   */
  objectType: string;
  /**
   * `parent` only: the parent-access requirement. The caller needs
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
  /** Parent qualified type for a `create` with a `parent` (create gated by a parent grant). */
  parentType?: string;
  /**
   * For a `create` gate with a `parent`, the SYNTHETIC parent rule the global-RBAC check
   * ORs in (at the create rule's own level, see `parentAction`) - so a caller
   * with that global rule on the PARENT type (e.g. a global system manager
   * creating an incident "for" a system) is offered the create affordance,
   * matching the backend's parent-gated create. Absent for gates with no parent.
   */
  parentAccessRule?: AccessRule;
  /**
   * For a `create` gate with a `parent`, the role the caller needs on the parent: the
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
   * Resolved resource id for `idParam` (or the parent id, for a `parent`
   * gate normalized to `idParam`), pulled from the call input via the contract's
   * declared path. `undefined` when the input did not carry it (e.g. gating a
   * control before an id exists).
   */
  resourceId?: string;
}

/** A contract procedure carries its `ProcedureMetadata` under oRPC's `~orpc.meta`. */
export interface ProcedureWithMeta {
  readonly "~orpc": { readonly meta: ProcedureMetadataBase };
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
 * split from `pluginId.resource` is faithful (used for `parent` and
 * `create` with a `parent`, which reference the parent by qualified type string).
 */
function syntheticRule(
  qualifiedType: string,
  level: TeamAccessAction,
): AccessRule {
  const dot = qualifiedType.indexOf(".");
  const pluginId = dot === -1 ? qualifiedType : qualifiedType.slice(0, dot);
  const resource = dot === -1 ? qualifiedType : qualifiedType.slice(dot + 1);
  return {
    id: `${resource}.${level}`,
    qualifiedId: `${pluginId}.${resource}.${level}`,
    resource,
    // Never rendered: this rule only feeds the global RBAC check, which reads
    // ids and the level. It is rebuilt from a qualified type string, so there
    // is no declared label to carry.
    resourceLabel: resource,
    resourceLabelPlural: resource,
    pluginId,
    level,
    description: "",
  };
}

/**
 * Derive the frontend gate for a procedure call from its contract metadata.
 *
 * @param procedure - a contract procedure, e.g. `AutomationApi.contract.updateAutomation`
 * @param input - the input about to be sent (needed for `idParam`/`parent`
 *   to resolve the resource id); omit for id-less modes (`create`, `type-scoped`).
 */
export function resolveProcedureGate({
  procedure,
  input,
}: {
  procedure: ProcedureWithMeta;
  input?: unknown;
}): ResolvedProcedureGate {
  const meta = procedure["~orpc"].meta;
  const rules = meta.access ?? [];
  const accessRule = rules[0];
  if (!accessRule) {
    return { kind: "noRule", userType: meta.userType ?? "authenticated" };
  }

  const ia = meta.instanceAccess;
  const objectType = qualifyResourceType({ pluginId: accessRule.pluginId, resource: accessRule.resource });
  const ownAction = teamActionForLevel({ level: accessRule.level });

  // No instance scoping, or the deliberate global opt-out: pure global-rule gate.
  if (!ia || ia.by === "global") {
    return { kind: "global", accessRule, objectType, action: ownAction };
  }
  switch (ia.by) {
    case "listFilter":
    case "record":
    case "bulk": {
      // Query-scoped reads / bulk writes: reachable surface, the server returns
      // the caller's authorized subset. No client pre-gate.
      return { kind: "open", accessRule, objectType, action: ownAction };
    }
    case "id": {
      return {
        kind: "idParam",
        accessRule,
        objectType,
        action: ownAction,
        resourceId: resolvedId(input, ia.idParam),
      };
    }
    case "create": {
      const parentType = ia.parent?.type;
      return {
        kind: "create",
        accessRule,
        objectType,
        parentType,
        // A parent-gated create is also authorized by a role satisfying the
        // create rule's level on the parent (global or team). Carry the
        // synthetic parent rule so the global path ORs it in; the team side is
        // covered by the `canCreate` query's parentType + parentAction.
        parentAccessRule: parentType ? syntheticRule(parentType, ownAction) : undefined,
        parentAction: parentType ? ownAction : undefined,
        // A sibling-gated create is also authorized by a `creator` grant on any
        // of these types; the team side is covered by the `canCreate` query.
        alsoAcceptCreatorOf: ia.alsoAcceptCreatorOf
          ? [...ia.alsoAcceptCreatorOf]
          : undefined,
        action: "manage",
      };
    }
    case "type": {
      return { kind: "typeScoped", accessRule, objectType, action: ia.action ?? ownAction };
    }
    case "parentRecord": {
      // Post-filter keyed by parent id: the server keeps the records the caller
      // may see, but throws FORBIDDEN when the caller has neither the own rule
      // globally nor any team grant on a parent at the own-rule action. Mirror
      // that so a gated query never errors.
      return { kind: "recordScoped", accessRule, objectType: ia.type, action: ownAction };
    }
    case "parent": {
      // Delegated to a PARENT type. The procedure's OWN rule still applies
      // (global, or a team grant on the parent at the rule's level), AND the
      // caller needs `action` access to the parent. The parent grant string the
      // backend checks is exactly `${type}.${action}`, so a SYNTHETIC parent
      // rule reconstructs it.
      const parentAction = ia.action ?? "read";
      return {
        kind: "parentScope",
        accessRule,
        objectType: ia.type,
        action: ownAction,
        parent: {
          accessRule: syntheticRule(ia.type, parentAction),
          action: parentAction,
          resourceId: resolvedId(input, ia.idParam),
        },
      };
    }
    case "object": {
      // Unknown at gate time (type and id come from the input): safe global gate.
      return { kind: "global", accessRule, objectType, action: ownAction };
    }
  }
}

/**
 * The gate for ONE CALL of a procedure (`useProcedureAccess`, and so
 * `useGatedQuery`), which can be stricter than the surface gate
 * {@link resolveProcedureGate} returns.
 *
 * A `listFilter` list is an "open" surface (the page is reachable and shows the
 * caller's subset), but the call itself throws FORBIDDEN when the caller holds
 * neither the global rule nor any grant that gives them a readable object of
 * the type (`autoAuthMiddleware`, G11). Treating the call as open fired a
 * guaranteed 403 for a team member without such a grant (a system hub's
 * Automations probe for a team that owns the system but no automation). The
 * call gate is therefore `recordScoped` on the list's own type: the global rule
 * OR a team grant on any concrete object of the type (types that follow a
 * system included), at the rule's own action.
 */
export function resolveCallGate({
  procedure,
  input,
}: {
  procedure: ProcedureWithMeta;
  input?: unknown;
}): ResolvedProcedureGate {
  const gate = resolveProcedureGate({ procedure, input });
  const ia = procedure["~orpc"].meta.instanceAccess;
  if (gate.kind === "open" && ia?.by === "listFilter") {
    return { ...gate, kind: "recordScoped" };
  }
  return gate;
}

/**
 * Whether a call of this procedure needs a signed-in caller: every user type
 * except `public` / `anonymous`. A guest's call of such a procedure is refused
 * before any rule is checked, so a gate must deny it whatever rules the
 * anonymous role holds.
 */
export function procedureNeedsSignIn({
  procedure,
}: {
  procedure: ProcedureWithMeta;
}): boolean {
  return userTypeNeedsAuth({ userType: procedure["~orpc"].meta.userType });
}

/** Whether a procedure declares no access rule (any caller its user type admits). */
export function procedureIsRuleless({
  procedure,
}: {
  procedure: ProcedureWithMeta;
}): boolean {
  return (procedure["~orpc"].meta.access ?? []).length === 0;
}
