import {
  AccessRule,
  ClientDefinition,
  Gate,
  GatePrincipal,
  InferClient,
  ProcedureWithMeta,
  ResourceType,
  corePlugin,
} from "@checkstack/common";
import { createApiRef } from "./api-ref";

export interface LoggerApi {
  info(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  debug(message: string, ...args: unknown[]): void;
}

export interface FetchApi {
  fetch(input: string | URL, init?: RequestInit): Promise<Response>;
  forPlugin(pluginId: string): {
    fetch(path: string, init?: RequestInit): Promise<Response>;
  };
}

/**
 * @public A plugin logs in the browser through it.
 */
export const loggerApiRef = createApiRef<LoggerApi>({ plugin: corePlugin, id: "logger" });
export const fetchApiRef = createApiRef<FetchApi>({ plugin: corePlugin, id: "fetch" });

/**
 * The caller's access could not be asked for: the request got no answer, or the
 * server had a fault. It is NOT "no access": the verdict stays `loading`, the
 * app keeps asking on its own, and `retry` asks at once.
 */
export interface AccessFailure {
  error: Error;
  retry: () => void;
}

/** A gate's verdict. `failure` is set while a fact it needs cannot be loaded. */
export interface AccessVerdict {
  loading: boolean;
  allowed: boolean;
  failure?: AccessFailure;
}

/** The caller facts behind every gate (see {@link AccessApi.useGatePrincipal}). */
export interface GatePrincipalResult {
  loading: boolean;
  principal: GatePrincipal;
  /** Set while the facts cannot be loaded; `loading` stays true then. */
  failure?: AccessFailure;
}

/**
 * Unified access API for checking user access via AccessRules.
 *
 * Uses the same AccessRule objects from plugin common packages
 * that are used in backend contracts.
 */
export interface AccessApi {
  /**
   * Check if the current user has access based on an AccessRule.
   *
   * @example
   * ```tsx
   * import { catalogAccess } from "@checkstack/catalog-common";
   *
   * const { allowed, loading } = accessApi.useAccess(catalogAccess.system.manage);
   * if (allowed) {
   *   // User can manage systems
   * }
   * ```
   */
  useAccess(accessRule: AccessRule): { loading: boolean; allowed: boolean };
  /**
   * Management-surface gate: may the user reach a management page / nav entry for
   * this resource type at all? True when the user holds the global `accessRule`
   * (RBAC), OR a team of theirs can create or manage ANY object of `objectType`
   * (ReBAC), OR - when `parentType` is given - manage any object of the parent
   * type (e.g. managing a system lets you reach the incidents surface for it).
   *
   * Use this for the coarse "can they see this surface" decision - route guards,
   * sidebar entries, and a management page's top-level `allowed`. Use
   * `useProcedureAccess` (or the fused `useGatedMutation`) for the create BUTTON
   * (a manager of an existing resource may see the page but not be allowed to
   * create new ones) and `useResourceAccess` for per-row controls.
   */
  useCanAccessType(params: {
    accessRule: AccessRule;
    objectType: ResourceType;
    parentType?: ResourceType;
  }): { loading: boolean; allowed: boolean };
  /**
   * Contract-derived coarse surface gate: same "can the user reach this
   * management surface at all" decision as `useCanAccessType`, but the access
   * rule + object type (+ parent type) are DERIVED from a REPRESENTATIVE
   * procedure of the page instead of hand-passed - so they cannot drift from the
   * contract. Pass any procedure of the page's primary type (e.g. its list or
   * create proc); OR several calls for a multi-type page.
   *
   * @example
   * ```tsx
   * const { allowed } = accessApi.useSurfaceAccess(AutomationApi.contract.listAutomations);
   * ```
   */
  useSurfaceAccess(
    procedure: ProcedureWithMeta,
  ): { loading: boolean; allowed: boolean };
  /**
   * Evaluate a {@link Gate} for the current caller: the ONE verdict behind the
   * route guard, the sidebar, the settings shell and the command palette. A
   * gate is data (`{ procedure }`, `{ anyRule }`, `{ signedIn }`, ...), so the
   * hook calls a CONSTANT set of hooks whatever the gate is: it is safe in a
   * guard component reused across route changes (rules of hooks).
   *
   * Gates only ever add ways in (no negation), so a gate already satisfied by
   * the facts loaded so far is reported `allowed` without waiting for the rest.
   */
  useGateAccess(gate: Gate): AccessVerdict;
  /**
   * The caller facts every {@link Gate} is evaluated against (signed in, granted
   * rules, team membership, team-grant types), loaded once and shared. Use it
   * to evaluate MANY gates at once (sidebar, palette, settings landing) with
   * `evaluateGate`; for one gate prefer `useGateAccess`.
   */
  useGatePrincipal(): GatePrincipalResult;
  /**
   * Per-resource access gate. Given a list of resource ids, resolves which the
   * current user may act on at `action` level, considering BOTH the global
   * `accessRule` (RBAC — grants ALL rows) AND team-derived per-object grants
   * (ReBAC). Use to gate per-row edit/delete/manage controls so a user who
   * manages system X never sees a manage action for system Y they cannot touch.
   *
   * Returns a `canAccess(id)` predicate. While loading, `canAccess` returns
   * `false` (fail-closed) — pair with `loading` if you want to defer rendering.
   * `action` defaults to `"manage"`.
   *
   * @example
   * ```tsx
   * const { canAccess } = accessApi.useResourceAccess({
   *   accessRule: catalogAccess.system.manage,
   *   objectType: catalogResourceTypes.system,
   *   resourceIds: systems.map((s) => s.id),
   * });
   * // ...
   * return <>{canAccess(system.id) && <EditButton />}</>;
   * ```
   */
  useResourceAccess(params: {
    accessRule: AccessRule;
    objectType: ResourceType;
    resourceIds: string[];
    action?: "read" | "operate" | "manage";
  }): {
    loading: boolean;
    /** True when the user has the global rule (every id is accessible). */
    hasGlobal: boolean;
    /** Predicate: may the user act on this id? False while loading. */
    canAccess: (id: string) => boolean;
  };
  /**
   * Whether the current user is authenticated (logged in). Use to gate UI that
   * needs a real user but no specific access rule - e.g. per-user actions like
   * muting your own anomaly notifications, which any logged-in user may do but
   * an anonymous visitor may not.
   *
   * @example
   * ```tsx
   * const { isAuthenticated } = accessApi.useIsAuthenticated();
   * if (isAuthenticated) {
   *   // show the per-user action
   * }
   * ```
   */
  useIsAuthenticated(): { loading: boolean; isAuthenticated: boolean };
  /**
   * DERIVED gate: resolve the exact authorization a procedure requires straight
   * from its contract metadata (`access` + `instanceAccess`), instead of the
   * caller hand-picking which of the hooks above matches the backend mode.
   *
   * Pass the contract procedure (e.g. `AutomationApi.contract.updateAutomation`)
   * and, for per-instance modes, the input about to be sent. The hook reads the
   * declared mode and dispatches: `global` → `useAccess`, `idParam` →
   * per-instance grant on the resolved id, `create` → create capability,
   * `type-scoped` → global-or-any-team-grant, `listFilter`/`record`/`bulk`
   * → open (server post-filters). `parent` (a for-parent read/write) is
   * normalized to an `idParam`/`open` gate on the parent type + a reconstructed
   * parent rule. Because the mode is derived, a call site can no longer gate on
   * the wrong thing - the drift class the "global-only team-grant" audit
   * surfaced.
   *
   * @example
   * ```tsx
   * // Per-instance edit gate - no hand-picked hook, no restated objectType:
   * const update = accessApi.useProcedureAccess(AutomationApi.contract.updateAutomation, { id });
   * // Create gate:
   * const create = accessApi.useProcedureAccess(AutomationApi.contract.createAutomation);
   *
   * return <>{create.allowed && <Button>New automation</Button>}{update.allowed && <EditButton />}</>;
   * ```
   */
  useProcedureAccess(
    procedure: ProcedureWithMeta,
    input?: unknown,
  ): AccessVerdict & {
    /**
     * The caller holds the procedure's rule globally (or it has none), so a
     * filtered list returns everything. `false`: allowed through a team grant
     * only, so an empty list means "nothing you can see". Omitted = `true`.
     */
    viaGlobalRule?: boolean;
  };
  /**
   * "Is this feature relevant to me?": may the user USE the surface a procedure
   * belongs to on at least ONE object, at the procedure's own level? Derived
   * from the contract like `useProcedureAccess`, and it always includes the team
   * path: the global rule, OR a team grant (viewer / responder / editor / owner,
   * including types that follow a system) on any object of the type, OR - for a
   * create procedure - the create capability (a team `creator` grant or a role on
   * a parent). Use it for onboarding and discovery (the welcome tour, "new for
   * you"), never to authorize a call: for a specific input use
   * `useProcedureAccess`.
   *
   * @example
   * ```tsx
   * const { allowed } = accessApi.useUsableAccess(IncidentApi.contract.listIncidents);
   * ```
   */
  useUsableAccess(
    procedure: ProcedureWithMeta,
  ): { loading: boolean; allowed: boolean };
}

export const accessApiRef = createApiRef<AccessApi>({ plugin: corePlugin, id: "access" });

export interface RpcApi {
  client: unknown;
  forPlugin<T extends ClientDefinition>(def: T): InferClient<T>;
}

export const rpcApiRef = createApiRef<RpcApi>({ plugin: corePlugin, id: "rpc" });

/**
 * Api refs the host owns: no plugin may provide an implementation for one of
 * them (the registry rejects the plugin). `accessApiRef` is deliberately NOT
 * here: the host registers a placeholder for it and the platform auth plugin
 * (first-party) supplies the real one.
 */
export const HOST_OWNED_API_REF_IDS: readonly string[] = [
  loggerApiRef.id,
  fetchApiRef.id,
  rpcApiRef.id,
];

/** Id namespace reserved for the host's own refs; only first-party plugins may use it. */
export const CORE_API_REF_NAMESPACE = "core.";
