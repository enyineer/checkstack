import type { Hook } from "@checkstack/common";
import type { LegacyApi } from "./legacy-api";
import { withCorrelationId } from "./correlation-context";
import {
  implement,
  os as baseOs,
  ORPCError,
  Router,
  isLazy,
  isProcedure,
  type ImplementerInternal,
} from "@orpc/server";
import { Logger } from "@checkstack/common";
import { pluginError } from "@checkstack/common/host";
import type { AnyContractProcedure, AnyContractRouter } from "@orpc/contract";
import { QueueManager } from "@checkstack/queue-api";
import { CacheManager } from "@checkstack/cache-api";
import {
  type AccessLevel,
  type AccessRule,
  type InstanceAccess,
  type InstanceAccessMode,
  type ObjectAccessAction,
  type ReadScope,
  EMPTY_READ_SCOPE,
  UNRESTRICTED_READ_SCOPE,
  isEmptyReadScope,
  type TeamAccessAction,
  ProcedureMetadata,
  qualifyResourceType,
  CORRELATION_ID_HEADER,
} from "@checkstack/common";
import { acceptCorrelationId } from "@checkstack/common/host";
import { SafeDatabase } from "./plugin-system";
import { Fetch, AuthService, AuthUser, RealUser, ServiceUser } from "./types";
import {
  isRuleGranted,
  teamActionForLevel,
  type PluginMetadata,
} from "@checkstack/common";
import { ACCESS_IDS_PER_CALL } from "./access-id-batches";
import { runDeclaredEffects } from "./declared-effects";
import {
  assertCredentialAllowsCall,
  boundAuthToCredential,
} from "./delegated-credential";
import { assertNotGitOpsLocked, type GitOpsLockService } from "./gitops-lock";
import type { Signal } from "@checkstack/signal-common";
import type { OutboxExecutor } from "./event-bus-types";

// =============================================================================
// CONTEXT TYPES
// =============================================================================

/**
 * Function type for emitting hooks from request handlers.
 */
export type EmitHookFn = <T>(args: {
  hook: Hook<T>;
  payload: T;
  /** See `EventBus.emit`: write an outbox hook inside this transaction. */
  tx?: OutboxExecutor;
  /** See `EventBus.emit`: when it happened, if not just now. */
  occurredAt?: Date;
}) => Promise<void>;

/**
 * Function type for broadcasting a realtime signal from the request pipeline
 * (what `meta.emits` uses). Best-effort: it never throws into a committed call.
 */
export type BroadcastSignalFn = <T>(args: {
  signal: Signal<T>;
  payload: T;
}) => Promise<void>;

export interface RpcContext {
  /**
   * The plugin metadata for this request.
   * Use this to access pluginId and other plugin configuration.
   */
  pluginMetadata: PluginMetadata;

  db: SafeDatabase<Record<string, unknown>>;
  logger: Logger;
  fetch: Fetch;
  auth: AuthService;
  user?: AuthUser;
  queueManager: QueueManager;
  cacheManager: CacheManager;
  /** Emit a hook event for cross-plugin communication */
  emitHook: EmitHookFn;
  /**
   * Broadcast a realtime signal to every connected client. Used by the
   * framework to honor a procedure's `meta.emits`; handlers declare `emits`
   * instead of calling this. Absent in contexts without a signal service
   * (some tests, scheduled jobs).
   */
  broadcastSignal?: BroadcastSignalFn;
  /**
   * Answers whether an object is GitOps-managed, so the framework can enforce a
   * procedure's `meta.gitops` lock. Absent when the GitOps plugin is not
   * loaded (nothing is locked then).
   */
  gitopsLock?: GitOpsLockService;
  /**
   * Inbound HTTP request headers (read-only view). Populated by the
   * `/api/*` and `/rest/*` Hono handlers in `core/backend`. Optional
   * because non-HTTP call sites (S2S clients, tests, scheduled queue
   * jobs) can construct an `RpcContext` without a backing request.
   */
  requestHeaders?: Headers;
  /**
   * Mutable response headers. Middleware (e.g. `correlationMiddleware`)
   * can set headers here, and the Hono handler that drives the oRPC
   * `RPCHandler` / `OpenAPIHandler` merges them onto the actual
   * `Response` after the procedure has run (each `set-cookie` is appended
   * separately, so a handler can set several cookies). Optional for the
   * same reason as `requestHeaders`: a handler that MUST set a header (for
   * example a session cookie) refuses the call when it is missing.
   */
  responseHeaders?: Headers;

  /**
   * Per-request result of the `bulk` instance-access mode. For each
   * `bulk` rule the middleware pre-partitions `input[idsParam]` into the
   * caller's manageable subset and the denied remainder, keyed by that
   * `idsParam`. A bulk WRITE handler MUST read this and mutate ONLY
   * `authorizedIds` (reporting `deniedIds` as forbidden), so an unauthorized id
   * is never acted on. Absent for every non-bulk endpoint; a handler that finds
   * it absent must treat the whole batch as denied (fail closed).
   */
  bulkAccess?: Record<
    string,
    { authorizedIds: string[]; deniedIds: string[] }
  >;

  /**
   * The caller's read scope for a `listFilter` procedure, resolved by the
   * middleware BEFORE the handler runs. Read it with `readScopeOf({ context })`
   * and apply it to the list query (`readScopeSql` for drizzle). Absent for every
   * other procedure.
   */
  readScope?: ReadScopeHandle;
}

/**
 * Context with authenticated real user
 *
 * @public Types a helper that a handler of a signed-in caller passes its context to.
 */
export interface UserRpcContext extends RpcContext {
  user: RealUser;
}

/**
 * Context with authenticated service
 *
 * @public Types a helper that a handler of a service call passes its context to.
 */
export interface ServiceRpcContext extends RpcContext {
  user: ServiceUser;
}

/**
 * The core oRPC server instance for the entire backend.
 * We use $context to define the required initial context for all procedures.
 */
export const os = baseOs.$context<RpcContext>();

// Re-export ProcedureMetadata from common for convenience

// =============================================================================
// RUNTIME GATING-DRIFT DETECTOR (dev/e2e only)
// =============================================================================

/**
 * Belt-and-suspenders net for the "shown-but-denied" gating-drift class: when a
 * real (authenticated) user is denied by the auth middleware, log it in dev/e2e
 * so a UI that offered a control the backend rejects surfaces loudly during
 * development and e2e runs (never in production - it is pure noise there, and a
 * denied request is not itself an error).
 *
 * The frontend gate is advisory; the primary defenses are the contract-derived
 * `useProcedureAccess` / gate-fused hooks (drift is structurally impossible on
 * that path). This detector covers the residual: hand-rolled calls, dynamic
 * dispatch, or a stale gate that slipped through. Drop `logGatingDrift(...)`
 * before any other denial `throw` to widen coverage.
 */
function logGatingDrift(params: {
  logger: Logger;
  qualifiedId: string;
  resource: string;
  userId: string | undefined;
  reason: string;
}): void {
  if (process.env.NODE_ENV === "production") return;
  const { logger, qualifiedId, resource, userId, reason } = params;
  // A real user denied here means the UI may have offered a control the backend
  // rejects. If `resource` is team-scoped by some OTHER procedure, this is the
  // exact "global-only team-grant" gap the audit chased.
  logger.warn(
    `[rlac-drift] denied "${qualifiedId}" for user ${userId ?? "?"} (${reason}). ` +
      `If "${resource}" is team-scoped elsewhere, a global-only gate here can ` +
      `lock out a legitimate team grant - verify the frontend gate matches the contract.`,
  );
}

/**
 * Whether a calling service plugin passes a procedure's `serviceScope`
 * allowlist. No (or an empty) scope admits every service. A pattern ending in
 * `*` is a prefix match (`auth-*`), anything else must equal the plugin id.
 *
 * Exported so a plugin that calls a scoped procedure can pin, in a test, that
 * it is actually on the allowlist: mocked RPC clients bypass this middleware,
 * so without such a test a missing entry only surfaces at runtime.
 */
export function isServiceAllowedByScope({
  pluginId,
  serviceScope,
}: {
  pluginId: string;
  serviceScope: readonly string[] | undefined;
}): boolean {
  if (!serviceScope || serviceScope.length === 0) return true;
  return serviceScope.some((allowedPattern) =>
    allowedPattern.endsWith("*")
      ? pluginId.startsWith(allowedPattern.slice(0, -1))
      : allowedPattern === pluginId,
  );
}

// =============================================================================
// UNIFIED AUTH MIDDLEWARE
// =============================================================================

/**
 * Unified authentication and authorization middleware.
 *
 * Automatically enforces based on contract metadata:
 * 1. User type (from meta.userType):
 *    - "anonymous": No authentication required, no access checks
 *    - "public": Anyone can attempt, access checked based on user type
 *    - "user": Only real users (frontend authenticated)
 *    - "service": Only services (backend-to-backend)
 *    - "authenticated": Either users or services, but must be authenticated (default)
 * 2. Access rules (from meta.access): unified access rules + resource-level access control
 *
 * Access Control Logic:
 * - Rules WITHOUT instanceAccess: require global access
 * - Rules WITH instanceAccess: S2S call to auth-backend decides based on:
 *   - Global access OR team grants (when resource is NOT teamOnly)
 *   - Team grants only (when resource IS teamOnly)
 *
 * Not exported from the package: routers get it through `implementContract` /
 * `rpc.implement`, which applies it so it can never be forgotten.
 */
export const autoAuthMiddleware = os.middleware(
  async ({ next: chainNext, context, procedure }, input: unknown) => {
    const meta = procedure["~orpc"]?.meta as ProcedureMetadata | undefined;
    // A procedure that declares `deletes` drops the deleted objects' team grants
    // once its handler has succeeded, on EVERY path through this middleware
    // (user, application and service callers alike), so each `return next(...)`
    // below is wrapped once instead of repeated.
    const deletes = meta?.deletes;
    // A procedure that declares `emits` broadcasts its signal(s) once its
    // handler has succeeded, on the same terms.
    const emits = meta?.emits;
    // A procedure that declares `gitops` is refused (FORBIDDEN) when the object
    // it names is managed by a GitOps repository. The check runs here, after
    // authorization succeeded (every path below reaches the handler only
    // through `next`) and before the handler, so no handler repeats it.
    const gitops = meta?.gitops;
    // The auth service as THIS caller's credential may use it. Handlers get the
    // bounded one, so a team role they look up never reaches past what the user
    // granted an access token. Below, `context.auth` (unbounded) answers only
    // for the procedure's own rules, which `assertCredentialAllowsCall` has
    // already matched against the token.
    const boundedAuth = boundAuthToCredential({
      auth: context.auth,
      user: context.user,
    });
    const rawNext =
      boundedAuth === context.auth
        ? chainNext
        : (((options?: Parameters<typeof chainNext>[0]) =>
            chainNext({
              ...options,
              context: { ...options?.context, auth: boundedAuth },
            })) as unknown as typeof chainNext);
    const next =
      deletes || emits || gitops
        ? (async (...args: Parameters<typeof rawNext>) => {
            if (gitops) {
              await assertNotGitOpsLocked({
                gitops,
                input,
                lock: context.gitopsLock,
              });
            }
            const result = await rawNext(...args);
            // The same routine an internal caller of a shared write runs
            // (`runDeclaredProcedureEffects`), so the two cannot diverge.
            await runDeclaredEffects({
              declared: { deletes, emits },
              input,
              output: result.output,
              broadcast: context.broadcastSignal,
              auth: context.auth,
              logger: context.logger,
            });
            return result;
          }) as unknown as typeof rawNext
        : rawNext;
    const requiredUserType = meta?.userType || "authenticated";
    const accessRules = meta?.access || [];
    // The procedure's ONE instance-access mode (a discriminated union on `by`),
    // applied to every access rule it names.
    const ia = meta?.instanceAccess;

    // Every rule is qualified by the plugin that OWNS it (`rule.qualifiedId`): a
    // contract may reference another plugin's rule (e.g. anomaly reading a
    // health check configuration), whose grants live under the owner's id.
    const qualifiedRules = accessRules.map((rule) => ({
      ...rule,
      qualifiedResourceType: qualifyResourceType({ pluginId: rule.pluginId, resource: rule.resource }),
    }));

    // A rule with no instanceAccess, OR an explicit `{ by: "global" }` (the
    // deliberate "this endpoint is not team-scoped" marker), is enforced purely
    // at the global-rule level: no per-resource team check.
    const globalOnlyRules =
      !ia || ia.by === "global" ? qualifiedRules : [];
    const instanceRules =
      ia && ia.by !== "global" ? qualifiedRules : [];
    /** The rules of one mode, each paired with that mode's typed config. */
    const rulesOf = <K extends InstanceAccessMode>(
      by: K,
    ): Array<
      (typeof qualifiedRules)[number] & { cfg: Extract<InstanceAccess, { by: K }> }
    > =>
      ia && ia.by === by
        ? qualifiedRules.map((rule) => ({
            ...rule,
            cfg: ia as Extract<InstanceAccess, { by: K }>,
          }))
        : [];
    const singleResourceRules = rulesOf("id");
    // List rules: the caller's read scope is resolved BEFORE the handler, which
    // applies it to its own database query (no post-filtering).
    const listResourceRules = rulesOf("listFilter");
    const recordResourceRules = rulesOf("record");
    const createResourceRules = rulesOf("create");
    // Bulk rules pre-partition an id ARRAY into the caller's authorized subset
    // before the handler runs (mass delete / mass resolve).
    const bulkManageRules = rulesOf("bulk");
    // Parent rules delegate the per-resource decision to a PARENT type (e.g.
    // "you may see incidents for system X iff you may see system X").
    const parentScopeRules = rulesOf("parent");
    const parentRecordRules = rulesOf("parentRecord");
    // Type-scoped rules gate a no-instance utility/catalog endpoint by ANY team
    // grant of the type (or the global rule).
    const typeScopedRules = rulesOf("type");
    // Object rules scope by the object NAMED IN THE INPUT (type and id both
    // from the request body) - generic access-administration endpoints.
    const objectRefRules = rulesOf("object");

    // 1. Handle anonymous endpoints - no auth required, no access checks
    if (requiredUserType === "anonymous") {
      return next({});
    }

    // An access token acts for a person, but only as far as they let it.
    assertCredentialAllowsCall({
      user: context.user,
      meta,
      method: procedure["~orpc"]?.route?.method,
    });

    // 2. Handle public endpoints - anyone can attempt
    if (requiredUserType === "public") {
      const user = context.user;

      // Check global-only rules based on user status
      if (globalOnlyRules.length > 0) {
        if (user && (user.type === "user" || user.type === "application")) {
          // Authenticated user - check their global accesss
          const userAccessRules = user.accessRules || [];
          for (const rule of globalOnlyRules) {
            const hasAccess =
              isRuleGranted({ granted: userAccessRules, rule: rule.qualifiedId });
            if (!hasAccess) {
              throw new ORPCError("FORBIDDEN", {
                message: `Missing access: ${rule.qualifiedId}`,
              });
            }
          }
        } else if (user && user.type === "service") {
          // Services are trusted
        } else {
          // Anonymous - check anonymous role
          const anonymousAccessRules =
            await context.auth.getAnonymousAccessRules();
          for (const rule of globalOnlyRules) {
            if (
              !isRuleGranted({
                granted: anonymousAccessRules,
                rule: rule.qualifiedId,
              })
            ) {
              throw new ORPCError("FORBIDDEN", {
                message: `Anonymous access not permitted for this resource`,
              });
            }
          }
        }
      }

      // For rules WITH instanceAccess on public endpoints:
      // - If user is authenticated, check via S2S (step 6)
      // - If anonymous, they get empty results from list filtering
      //   (since they have no team grants - S2S will filter everything)

      // If there are no instance rules, we can return early for public endpoints
      if (instanceRules.length === 0) {
        return next({});
      }
      // Otherwise, fall through to step 6 for instance-level checks
    }

    // 3. Enforce authentication for user/service/authenticated types
    if (requiredUserType !== "public" && !context.user) {
      throw new ORPCError("UNAUTHORIZED", {
        message: "Authentication required",
      });
    }

    const user = context.user;

    // 4. Enforce user type
    if (user) {
      if (requiredUserType === "user" && user.type !== "user") {
        throw new ORPCError("FORBIDDEN", {
          message: "This endpoint is for users only",
        });
      }
      if (requiredUserType === "service" && user.type !== "service") {
        throw new ORPCError("FORBIDDEN", {
          message: "This endpoint is for services only",
        });
      }
    }

    // 5. Skip remaining checks for services - they are trusted
    if (user?.type === "service") {
      // SECURITY: Check service-level scope restrictions
      if (
        !isServiceAllowedByScope({
          pluginId: user.pluginId,
          serviceScope: meta?.serviceScope,
        })
      ) {
        throw new ORPCError("FORBIDDEN", {
          message: `Service '${user.pluginId}' is not allowed to call this endpoint`,
        });
      }
      // A trusted service reads everything: an unrestricted scope for a
      // `listFilter` list (the handler still applies it, uniformly).
      if (ia?.by === "listFilter") {
        const serviceScope = createReadScopeHandle({
          scope: UNRESTRICTED_READ_SCOPE,
        });
        return next({ context: { readScope: serviceScope } });
      }
      return next({});
    }

    // 6. Check access rules (for real users, applications, and anonymous on public endpoints)
    const userId = user?.id;
    const userType = user?.type as "user" | "application" | undefined;
    const userAccessRules = user?.accessRules || [];

    // Check global-only rules (for non-public endpoints - public already handled above)
    if (requiredUserType !== "public") {
      for (const rule of globalOnlyRules) {
        const hasAccess =
          isRuleGranted({ granted: userAccessRules, rule: rule.qualifiedId });
        if (!hasAccess) {
          // Dev/e2e drift signal: a real user denied a GLOBAL-ONLY gate is the
          // canonical "global-only team-grant" case (the rule may be team-scoped
          // by another procedure, in which case this gate wrongly locks out the
          // team grant). No-op in production.
          if (userId) {
            logGatingDrift({
              logger: context.logger,
              qualifiedId: rule.qualifiedId,
              resource: rule.resource,
              userId,
              reason: "global-only rule, caller holds no matching global grant",
            });
          }
          throw new ORPCError("FORBIDDEN", {
            message: `Missing access: ${rule.qualifiedId}`,
          });
        }
      }
    }

    // Type-scoped rules: authorize a no-instance utility/catalog endpoint when
    // the caller holds the global rule OR ANY team grant of the rule's resource
    // type (viewer/editor/owner on any instance, or a create-capability grant so
    // a team member who may CREATE the type can open its authoring UI before
    // owning an instance). No `next({})` here - this only THROWS on denial, so a
    // procedure with other instance rules still runs their handlers below.
    for (const rule of typeScopedRules) {
      const hasGlobalAccess =
        isRuleGranted({ granted: userAccessRules, rule: rule.qualifiedId });
      if (hasGlobalAccess) continue;
      // A team grant requires a real (user/application) principal. Anonymous
      // callers on a (mis)configured public type-scoped endpoint have none.
      if (!userId || !userType) {
        throw new ORPCError("FORBIDDEN", {
          message: `Missing access: ${rule.qualifiedId}`,
        });
      }
      const action =
        rule.cfg.action ??
        teamActionForLevel({ level: rule.level });
      const { hasGrant } = await context.auth.hasAnyTypeGrant({
        userId,
        userType,
        objectType: rule.qualifiedResourceType,
        action,
        includeCreator: true,
      });
      if (!hasGrant) {
        throw new ORPCError("FORBIDDEN", {
          message: `Missing access: ${rule.qualifiedId}`,
        });
      }
    }

    // Pre-check: Single resource access rules
    // For these, user MUST have either global access OR team grant
    for (const rule of singleResourceRules) {
      const resourceId = getNestedValue(input, rule.cfg.idParam);

      // Resolve the caller's global-rule verdict once (anonymous callers use
      // the anonymous role's rules; everyone else uses their own granted set).
      let hasGlobalAccess: boolean;
      if (!userId || !userType) {
        const anonymousAccessRules =
          await context.auth.getAnonymousAccessRules();
        hasGlobalAccess =
          isRuleGranted({ granted: anonymousAccessRules, rule: rule.qualifiedId });
      } else {
        hasGlobalAccess =
          isRuleGranted({ granted: userAccessRules, rule: rule.qualifiedId });
      }

      // FAIL CLOSED: if the configured idParam does not resolve to a resource
      // id (a typo in the contract, an optional/absent field, or a malformed
      // request) we cannot evaluate a team grant for it. Silently skipping the
      // check would grant access, so we require global access and otherwise
      // deny. The boot-time contract validator additionally cross-checks
      // idParam against the input schema to catch the typo case before any
      // traffic arrives.
      if (!resourceId) {
        if (hasGlobalAccess) continue;
        throw new ORPCError("FORBIDDEN", {
          message: `Access denied: missing resource identifier '${rule.cfg.idParam}' for ${rule.resource}`,
        });
      }

      // Anonymous callers cannot hold team grants, so a resolved resource id
      // is reachable only via global access AND only when the object is not
      // team-private (the global path is closed for private objects).
      if (!userId || !userType) {
        const visible =
          hasGlobalAccess &&
          (await isAllPublicForAnonymous({
            auth: context.auth,
            objectType: rule.qualifiedResourceType,
            objectIds: [resourceId],
          }));
        if (visible) continue;
        throw new ORPCError("FORBIDDEN", {
          message: "Authentication required to access this item.",
          data: { resource: rule.resource, resourceId },
        });
      }

      const hasAccess = await checkResourceAccessViaS2S({
        auth: context.auth,
        userId,
        userType,
        resourceType: rule.qualifiedResourceType,
        resourceId,
        action: teamActionForLevel({ level: rule.level }),
        hasGlobalAccess,
      });

      if (!hasAccess) {
        throw new ORPCError("FORBIDDEN", {
          message: "Access denied to this item.",
          data: { resource: rule.resource, resourceId },
        });
      }
    }

    // Pre-check: Parent-scoped endpoints (single/multi parent id).
    // "You may access this resource iff you may access its PARENT (e.g. system)."
    // Two checks, BOTH required:
    //  1. The procedure's OWN rule (e.g. `incident.incident.read`): held
    //     globally (anonymous: via the Anonymous role), OR - real users and
    //     applications only - satisfied by a TEAM grant on EVERY parent at the
    //     action the rule's level maps to (a team that can read system S may read
    //     S's incidents; a team that can manage S may manage S's attached data).
    //  2. Access to every PARENT at `ps.action` (the parent's global rule or a
    //     team grant; team-private parents are closed to anonymous callers).
    for (const rule of parentScopeRules) {
      const ps = rule.cfg;
      const action = ps.action ?? "read";
      const parentGlobalRuleId = `${ps.type}.${action}`;
      const parentIds = distinctIds({ input, path: ps.idParam });

      const callerRules =
        !userId || !userType
          ? await context.auth.getAnonymousAccessRules()
          : userAccessRules;
      if (!isRuleGranted({ granted: callerRules, rule: rule.qualifiedId })) {
        const grantedViaTeam =
          !!userId &&
          !!userType &&
          parentIds.length > 0 &&
          // A team's role on a system extends to what is attached to it.
          (await firstInaccessibleId({
            auth: context.auth,
            userId,
            userType,
            resourceType: ps.type,
            resourceIds: parentIds,
            action: teamActionForLevel({ level: rule.level }),
            hasGlobalAccess: false,
          })) === undefined;
        if (!grantedViaTeam) {
          throw new ORPCError("FORBIDDEN", {
            message: `Missing access: ${rule.qualifiedId}`,
          });
        }
      }

      // Caller's GLOBAL verdict on the PARENT type (anonymous uses the anonymous
      // role's rules; everyone else uses their own granted set).
      let hasGlobalParentAccess: boolean;
      if (!userId || !userType) {
        const anon = await context.auth.getAnonymousAccessRules();
        hasGlobalParentAccess =
          isRuleGranted({ granted: anon, rule: parentGlobalRuleId });
      } else {
        hasGlobalParentAccess =
          isRuleGranted({ granted: userAccessRules, rule: parentGlobalRuleId });
      }

      // FAIL CLOSED: no resolvable parent id means we cannot evaluate scope.
      if (parentIds.length === 0) {
        if (hasGlobalParentAccess) continue;
        throw new ORPCError("FORBIDDEN", {
          message: `Access denied: missing parent identifier '${ps.idParam}' for ${ps.type}`,
        });
      }

      // Anonymous callers cannot hold team grants — only global parent access,
      // and only to parents that are not team-private.
      if (!userId || !userType) {
        const visible =
          hasGlobalParentAccess &&
          (await isAllPublicForAnonymous({
            auth: context.auth,
            objectType: ps.type,
            objectIds: parentIds,
          }));
        if (visible) continue;
        throw new ORPCError("FORBIDDEN", {
          message: `Authentication required to access ${ps.type}`,
        });
      }

      // Authenticated: require `action` access to EVERY referenced parent.
      const deniedParentId = await firstInaccessibleId({
        auth: boundedAuth,
        userId,
        userType,
        resourceType: ps.type,
        resourceIds: parentIds,
        action,
        hasGlobalAccess: hasGlobalParentAccess,
      });
      if (deniedParentId !== undefined) {
        throw new ORPCError("FORBIDDEN", {
          message: "Access denied to this item.",
          data: { resource: ps.type, resourceId: deniedParentId },
        });
      }
    }

    // Pre-check: Object-ref endpoints.
    // "You may edit this if you can MANAGE the object named by the input." The
    // object TYPE and id both come from the request body (generic-over-type
    // access-administration endpoints). The rule's own qualified id is the global
    // admin OR-override; otherwise derive the object's own global rule
    // (`${objectType}.${action}`) and consult team grants via the same S2S check
    // native scoping uses. Anonymous callers hold no grants, so they need the
    // override. Fail CLOSED when the params do not resolve.
    for (const rule of objectRefRules) {
      const objectRef = rule.cfg;
      const action = objectRef.action ?? "manage";

      // Global admin override = this endpoint's own access rule (e.g. teams.manage).
      const hasAdminOverride =
        isRuleGranted({ granted: userAccessRules, rule: rule.qualifiedId });
      if (hasAdminOverride) continue;

      const objectType = getNestedValue(input, objectRef.typeParam);
      const objectId = getNestedValue(input, objectRef.idParam);
      if (!objectType || !objectId) {
        throw new ORPCError("FORBIDDEN", {
          message: `Access denied: missing object reference ('${objectRef.typeParam}'/'${objectRef.idParam}')`,
        });
      }

      // Team grants require a real (user/application) principal.
      if (!userId || !userType) {
        throw new ORPCError("FORBIDDEN", {
          message: "Authentication required to manage access to this item.",
          data: { resource: objectType, resourceId: objectId },
        });
      }

      // The object's OWN global rule, derived by the RLAC keying convention.
      // `share` (owner-only) has no rule level of its own: the object's global
      // path for it is its `manage` rule.
      const hasResourceGlobal = isRuleGranted({
        granted: userAccessRules,
        rule: `${objectType}.${action === "share" ? "manage" : action}`,
      });

      const ok = await checkResourceAccessViaS2S({
        auth: boundedAuth,
        userId,
        userType,
        resourceType: objectType,
        resourceId: objectId,
        action,
        hasGlobalAccess: hasResourceGlobal,
      });
      if (!ok) {
        throw new ORPCError("FORBIDDEN", {
          message: "You need manage access to this item to change its team access.",
          data: { resource: objectType, resourceId: objectId },
        });
      }
    }

    // Pre-check: Create endpoints
    // Authorize the create via the auth service, which lets a team member who
    // holds a create-capability grant through (not just global-manage holders),
    // resolves the owning team, or throws FORBIDDEN / OWNER_TEAM_REQUIRED. The
    // resolved owner is remembered and written AFTER the handler (the resource
    // id only exists then). Only reachable for authenticated users — services
    // short-circuit earlier and anonymous fails the auth requirement.
    const pendingOwnerWrites: Array<{
      resourceType: string;
      idField: string;
      teamId: string;
      isPrivate: boolean;
    }> = [];
    if (createResourceRules.length > 0 && userId && userType) {
      for (const rule of createResourceRules) {
        const createCfg = rule.cfg;
        const requestedTeamId = getNestedValue(
          input,
          createCfg.teamIdParam ?? "teamId",
        );
        const hasGlobalManage =
          isRuleGranted({ granted: userAccessRules, rule: rule.qualifiedId });

        // Parent-gated create: a caller who can MANAGE the referenced parent
        // resource(s) (e.g. the system(s) an incident is "for") is authorized to
        // create, without needing a per-type create-capability grant. They must
        // be able to manage ALL referenced parents.
        let parentAuthorized = false;
        if (createCfg.parent) {
          const parentIds = distinctIds({
            input,
            path: createCfg.parent.idParam,
          });
          if (parentIds.length > 0) {
            const parentType = createCfg.parent.type;
            // The role needed on the parent is the create rule's own level: a
            // team Responder on a system may create what an `operate` rule
            // ("respond to incidents") creates for it; a `manage`-level create
            // (configuration) still needs an Editor.
            const parentAction = teamActionForLevel({ level: rule.level });
            const hasGlobalParentManage =
              isRuleGranted({ granted: userAccessRules, rule: `${parentType}.${parentAction}` });
            const deniedParentId = await firstInaccessibleId({
              auth: context.auth,
              userId,
              userType,
              resourceType: parentType,
              resourceIds: parentIds,
              action: parentAction,
              hasGlobalAccess: hasGlobalParentManage,
            });
            parentAuthorized = deniedParentId === undefined;
          }
        }

        // Sibling-gated create: a caller who holds a `creator` capability on any
        // of the listed sibling TYPES is authorized to create this resource,
        // without a per-type create-capability grant of its own (e.g. a
        // `catalog.system` creator may also create `catalog.group`). Skipped when
        // a global-manage holder or the parent gate already authorized. Strictly
        // the type-level creator grant - an instance manage grant does not count
        // here (that is what `parent` is for).
        let siblingAuthorized = false;
        if (
          !hasGlobalManage &&
          !parentAuthorized &&
          createCfg.alsoAcceptCreatorOf &&
          createCfg.alsoAcceptCreatorOf.length > 0
        ) {
          const siblingChecks = await Promise.all(
            createCfg.alsoAcceptCreatorOf.map((siblingType) =>
              context.auth
                .hasCreateCapability({
                  userId,
                  userType,
                  objectType: siblingType,
                })
                .then((r) => r.hasCapability)
                .catch(() => false),
            ),
          );
          siblingAuthorized = siblingChecks.some(Boolean);
        }

        // Propagates ORPCError (FORBIDDEN / BAD_REQUEST OWNER_TEAM_REQUIRED) to
        // the caller. Not fail-open: a create that cannot be authorized must be
        // rejected. `alreadyAuthorized` short-circuits the per-type
        // create-capability requirement when the parent or sibling gate passed.
        const { ownerTeamId, isPrivate } =
          await context.auth.authorizeCreate({
            userId,
            userType,
            objectType: rule.qualifiedResourceType,
            requestedTeamId,
            hasGlobalManage,
            alreadyAuthorized: parentAuthorized || siblingAuthorized,
          });

        if (ownerTeamId) {
          pendingOwnerWrites.push({
            resourceType: rule.qualifiedResourceType,
            idField: createCfg.idField ?? "id",
            teamId: ownerTeamId,
            isPrivate,
          });
        }
      }
    }

    // Pre-handler: bulk-manage endpoints.
    // Partition each declared id array into the caller's authorized subset
    // (global rule OR per-id manage grant) and the denied remainder, and expose
    // both to the handler via `context.bulkAccess`. This runs BEFORE the handler
    // so a bulk WRITE never mutates an unauthorized id (the fail-open hazard of
    // a post-filter on a mutation). Only reachable for authenticated real users
    // — services short-circuit at step 5 and anonymous fails step 3.
    const bulkAccess: Record<
      string,
      { authorizedIds: string[]; deniedIds: string[] }
    > = {};
    if (bulkManageRules.length > 0 && userId && userType) {
      for (const rule of bulkManageRules) {
        const idsParam = rule.cfg.idsParam;
        const requestedIds = distinctIds({ input, path: idsParam });
        const hasGlobalAccess =
          isRuleGranted({ granted: userAccessRules, rule: rule.qualifiedId });

        // Resolved per id even with the global rule: that rule does not open
        // another team's private objects, here as little as in the single-object
        // call (`by: "id"`).
        const authorizedIds = await getAccessibleResourceIdsViaS2S({
          auth: context.auth,
          userId,
          userType,
          resourceType: rule.qualifiedResourceType,
          resourceIds: requestedIds,
          action: teamActionForLevel({ level: rule.level }),
          hasGlobalAccess,
        });

        const authorizedSet = new Set(authorizedIds);
        bulkAccess[idsParam] = {
          authorizedIds: requestedIds.filter((id) => authorizedSet.has(id)),
          deniedIds: requestedIds.filter((id) => !authorizedSet.has(id)),
        };
      }
    }

    // Pre-handler: `listFilter` read scope. The caller's grants are resolved
    // ONCE into a `ReadScope` (everything-except / these-ids) and handed to the
    // handler, which applies it to its own database query so pages are filtered
    // before limit/offset. Nothing is post-filtered; `readScopeOf` marks the
    // scope as used and a handler that never reads it fails the request below
    // (a forgotten scope must never return an unfiltered list).
    let readScope: ReadScopeHandle | undefined;
    for (const rule of listResourceRules) {
      const resolved = await resolveListReadScope({
        auth: context.auth,
        rule,
        userId,
        userType,
        userAccessRules,
      });
      // G11: a caller with no global rule AND no team grant of the type is
      // categorically unauthorized: a meaningful 403, not a silent empty list.
      if (
        userId &&
        userType &&
        !resolved.hasGlobalAccess &&
        isEmptyReadScope({ scope: resolved.scope }) &&
        (await isCategoricallyUnauthorizedViaS2S({
          auth: context.auth,
          userId,
          userType,
          resourceType: rule.qualifiedResourceType,
          action: teamActionForLevel({ level: rule.level }),
          hasGlobalAccess: false,
        }))
      ) {
        throw resourceScopeDenied(rule);
      }
      readScope = createReadScopeHandle({ scope: resolved.scope });
    }

    // Execute handler. Partial-merge style (no `...context` spread) so the
    // bulkAccess partition / readScope reach the handler without widening the
    // inferred context chain type (see correlationMiddleware for the rationale).
    const hasBulk = Object.keys(bulkAccess).length > 0;
    const result =
      hasBulk || readScope
        ? await next({
            context: {
              ...(hasBulk ? { bulkAccess } : {}),
              ...(readScope ? { readScope } : {}),
            },
          })
        : await next({});
    if (readScope && !readScope.used) {
      context.logger.error(
        `listFilter: the handler of ${context.pluginMetadata.pluginId} never read its read scope (call readScopeOf and filter the query)`,
      );
      throw new ORPCError("INTERNAL_SERVER_ERROR", {
        message: "Handler did not apply the caller's read scope",
      });
    }

    // Post-grant: write the owning-team grant for newly-created resources, now
    // that the handler has produced the resource id. The handler has ALREADY
    // committed the resource row at this point, so there is no rollback: if the
    // owner write fails the auth client re-throws and the create surfaces a
    // 5xx, leaving the resource ownerless (it falls back to global-rule access,
    // not the intended team — a consistency gap, not a leak). Re-throwing keeps
    // the failure loud; a cross-store saga/reconciler would be the real fix.
    if (
      pendingOwnerWrites.length > 0 &&
      result.output &&
      typeof result.output === "object"
    ) {
      for (const write of pendingOwnerWrites) {
        const resourceId = getNestedValue(result.output, write.idField);
        if (!resourceId) {
          throw new ORPCError("INTERNAL_SERVER_ERROR", {
            message: `Create succeeded but no resource id found at "${write.idField}" to record team ownership`,
          });
        }
        await context.auth.setOwner({
          objectType: write.resourceType,
          objectId: resourceId,
          teamId: write.teamId,
          // Only mark private when explicitly requested. The default is a
          // team-managed, globally-readable object (a `public` viewer marker).
          isPrivate: write.isPrivate ? true : undefined,
        });
      }
    }

    // Post-filter: Record endpoints (bulk queries returning Record<resourceId, data>)
    // For these, remove record keys user doesn't have access to
    if (
      recordResourceRules.length > 0 &&
      result.output &&
      typeof result.output === "object"
    ) {
      const mutableOutput = result.output as Record<string, unknown>;

      for (const rule of recordResourceRules) {
        const outputKey = rule.cfg.key;
        const record = mutableOutput[outputKey];

        if (record === undefined) {
          context.logger.error(
            `resourceAccess: expected "${outputKey}" in response but not found`,
          );
          throw new ORPCError("INTERNAL_SERVER_ERROR", {
            message: "Invalid response shape for filtered endpoint",
          });
        }

        if (
          typeof record !== "object" ||
          record === null ||
          Array.isArray(record)
        ) {
          context.logger.error(
            `resourceAccess: "${outputKey}" must be an object (record)`,
          );
          throw new ORPCError("INTERNAL_SERVER_ERROR", {
            message: "Invalid response shape for filtered endpoint",
          });
        }

        const recordObj = record as Record<string, unknown>;
        const resourceIds = Object.keys(recordObj);

        // If no user (anonymous), check if they have global access via anonymous role
        if (!userId || !userType) {
          const anonymousAccessRules =
            await context.auth.getAnonymousAccessRules();
          const hasGlobalAccess =
            isRuleGranted({ granted: anonymousAccessRules, rule: rule.qualifiedId });

          if (!hasGlobalAccess) {
            // No global access and can't have team grants - return empty record
            mutableOutput[outputKey] = {};
            continue;
          }
          // Global access via the anonymous role - every NON-private key.
          mutableOutput[outputKey] = pickRecordKeys({
            record: recordObj,
            keep: new Set(
              await filterPublicIdsForAnonymous({
                auth: context.auth,
                objectType: rule.qualifiedResourceType,
                objectIds: resourceIds,
              }),
            ),
          });
          continue;
        }

        const hasGlobalAccess =
          isRuleGranted({ granted: userAccessRules, rule: rule.qualifiedId });

        const accessibleIds = await getAccessibleResourceIdsViaS2S({
          auth: context.auth,
          userId,
          userType,
          resourceType: rule.qualifiedResourceType,
          resourceIds,
          action: teamActionForLevel({ level: rule.level }),
          hasGlobalAccess,
        });

        const accessibleSet = new Set(accessibleIds);
        const filteredRecord: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(recordObj)) {
          if (accessibleSet.has(key)) {
            filteredRecord[key] = value;
          }
        }

        // G11: same disambiguation as the list branch — a categorically
        // unauthorized caller gets a 403, not a silently-emptied record.
        if (
          Object.keys(filteredRecord).length === 0 &&
          (await isCategoricallyUnauthorizedViaS2S({
            auth: context.auth,
            userId,
            userType,
            resourceType: rule.qualifiedResourceType,
            action: teamActionForLevel({ level: rule.level }),
            hasGlobalAccess,
          }))
        ) {
          throw resourceScopeDenied(rule);
        }

        mutableOutput[outputKey] = filteredRecord;
      }
    }

    // Post-filter: Parent-scoped record endpoints (bulk queries returning
    // Record<parentId, data>). Strip keys whose PARENT the caller cannot access.
    if (
      parentRecordRules.length > 0 &&
      result.output &&
      typeof result.output === "object"
    ) {
      const mutableOutput = result.output as Record<string, unknown>;

      for (const rule of parentRecordRules) {
        const ps = rule.cfg;
        const action = ps.action ?? "read";
        const parentGlobalRuleId = `${ps.type}.${action}`;
        const outputKey = ps.key;
        const record = mutableOutput[outputKey];

        if (record === undefined) {
          context.logger.error(
            `resourceAccess: expected "${outputKey}" in response but not found`,
          );
          throw new ORPCError("INTERNAL_SERVER_ERROR", {
            message: "Invalid response shape for filtered endpoint",
          });
        }
        if (
          typeof record !== "object" ||
          record === null ||
          Array.isArray(record)
        ) {
          context.logger.error(
            `resourceAccess: "${outputKey}" must be an object (record)`,
          );
          throw new ORPCError("INTERNAL_SERVER_ERROR", {
            message: "Invalid response shape for filtered endpoint",
          });
        }

        const recordObj = record as Record<string, unknown>;
        const parentIds = Object.keys(recordObj);

        if (!userId || !userType) {
          const anon = await context.auth.getAnonymousAccessRules();
          const hasGlobalParentAccess =
            isRuleGranted({ granted: anon, rule: parentGlobalRuleId }) &&
            // The procedure's OWN rule must be in the Anonymous role too.
            isRuleGranted({ granted: anon, rule: rule.qualifiedId });
          mutableOutput[outputKey] = hasGlobalParentAccess
            ? pickRecordKeys({
                record: recordObj,
                keep: new Set(
                  await filterPublicIdsForAnonymous({
                    auth: context.auth,
                    objectType: ps.type,
                    objectIds: parentIds,
                  }),
                ),
              })
            : {};
          continue;
        }

        const hasGlobalParentAccess =
          isRuleGranted({ granted: userAccessRules, rule: parentGlobalRuleId });

        const accessibleIds = await getAccessibleResourceIdsViaS2S({
          auth: boundedAuth,
          userId,
          userType,
          resourceType: ps.type,
          resourceIds: parentIds,
          action,
          hasGlobalAccess: hasGlobalParentAccess,
        });

        const accessibleSet = new Set(accessibleIds);

        // The procedure's OWN rule: without it globally, a record survives only
        // where the caller holds a TEAM grant on that parent at the action the
        // rule's level maps to (see the pre-check above).
        const ownRuleGranted = isRuleGranted({
          granted: userAccessRules,
          rule: rule.qualifiedId,
        });
        let ownRuleSet: Set<string> | undefined;
        if (!ownRuleGranted) {
          ownRuleSet = new Set(
            await getAccessibleResourceIdsViaS2S({
              auth: context.auth,
              userId,
              userType,
              resourceType: ps.type,
              resourceIds: parentIds,
              action: teamActionForLevel({ level: rule.level }),
              hasGlobalAccess: false,
            }),
          );
          // Forbidden only when the caller holds NO team grant of the parent
          // type at that action. Deciding by the OUTPUT keys alone threw for an
          // empty result (a system with no maintenance windows in range) at a
          // team that owns the system: the records were empty, not forbidden.
          if (
            ownRuleSet.size === 0 &&
            (await isCategoricallyUnauthorizedViaS2S({
              auth: context.auth,
              userId,
              userType,
              resourceType: ps.type,
              action: teamActionForLevel({ level: rule.level }),
              hasGlobalAccess: false,
            }))
          ) {
            throw new ORPCError("FORBIDDEN", {
              message: `Missing access: ${rule.qualifiedId}`,
            });
          }
        }

        const filteredRecord: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(recordObj)) {
          if (accessibleSet.has(key) && (!ownRuleSet || ownRuleSet.has(key))) {
            filteredRecord[key] = value;
          }
        }

        if (
          Object.keys(filteredRecord).length === 0 &&
          (await isCategoricallyUnauthorizedViaS2S({
            auth: context.auth,
            userId,
            userType,
            resourceType: ps.type,
            action,
            hasGlobalAccess: hasGlobalParentAccess,
          }))
        ) {
          throw resourceScopeDenied({
            resource: ps.type,
            level: action,
            qualifiedId: parentGlobalRuleId,
            qualifiedResourceType: ps.type,
          });
        }

        mutableOutput[outputKey] = filteredRecord;
      }
    }

    return result;
  },
);

// =============================================================================
// CORRELATION ID MIDDLEWARE
// =============================================================================


/**
 * Per-request observability middleware.
 *
 * Behavior:
 * - Reads `x-correlation-id` from `context.requestHeaders` (populated by the
 *   `/api/*` and `/rest/*` Hono handlers in `core/backend`).
 * - Generates a fresh UUID v4 via `crypto.randomUUID()` if absent. This is
 *   the ONLY generation site for correlation IDs in the platform — handlers
 *   must NOT mint new IDs on their own.
 * - Binds `{ correlationId, pluginId, userId? }` onto a child logger via
 *   `ctx.logger.child(...)` so every subsequent log line in the request
 *   carries that metadata automatically.
 * - Writes the ID back to `context.responseHeaders` (if available) so the
 *   outer Hono handler can echo `x-correlation-id` on the response, letting
 *   the caller correlate their own client-side trace to the server log.
 *
 * Note on the echo: oRPC middleware has no direct access to the outgoing
 * `Response` object — the framework constructs it from the procedure's
 * return value AFTER middleware has finished. We use the mutable
 * `responseHeaders` bag on `RpcContext` as a thin write-through: the Hono
 * route handler merges those headers onto the `Response` post-handle. When
 * an `RpcContext` is constructed without `responseHeaders` (S2S clients,
 * tests), the echo silently no-ops; the ID is still bound to the child
 * logger so server-side correlation still works.
 *
 * Order matters: it runs BEFORE `autoAuthMiddleware` so that auth failures
 * still log with the correlation ID attached. `implementContract` applies both
 * in that order; routers never compose them by hand.
 */
export const correlationMiddleware = os.middleware(
  async ({ next, context }) => {
    const correlationId =
      acceptCorrelationId({
        value: context.requestHeaders?.get(CORRELATION_ID_HEADER),
      }) ?? crypto.randomUUID();

    context.responseHeaders?.set(CORRELATION_ID_HEADER, correlationId);

    const meta: Record<string, unknown> = {
      correlationId,
      pluginId: context.pluginMetadata.pluginId,
    };
    if (context.user && "id" in context.user) {
      meta.userId = context.user.id;
    }

    // `child` is optional on the Logger interface so minimal test-mock
    // loggers don't have to implement it. Production Winston loggers
    // always do; gracefully fall back to the base logger otherwise so
    // the middleware never breaks a request just because metadata
    // binding wasn't possible.
    const boundLogger = context.logger.child
      ? context.logger.child(meta)
      : context.logger;

    // Partial-merge style (no `...context` spread): oRPC merges the
    // returned context fields onto the existing context. Spreading
    // would widen TypeScript's inferred chain type and surface
    // TS2883 "inferred type cannot be named" errors in downstream
    // packages whose routers compose this middleware.
    //
    // Calls the handler makes to other plugins carry the same id
    // (`correlationHeaders` in the RPC client).
    return withCorrelationId({
      correlationId,
      run: () => next({ context: { logger: boundLogger } }),
    });
  },
);

/**
 * Extract a nested value from an object using dot notation.
 * E.g., getNestedValue({ params: { id: "123" } }, "params.id") => "123"
 */
function getNestedValue(obj: unknown, path: string): string | undefined {
  const parts = path.split(".");
  let current: unknown = obj;
  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === "string" ? current : undefined;
}

/**
 * Like getNestedValue, but resolves a value that may be a single string or an
 * array of strings (e.g. an incident's `systemIds`) to a string array. Returns
 * an empty array when absent. Used by parent-gated create authorization.
 */
function getNestedValues(obj: unknown, path: string): string[] {
  const parts = path.split(".");
  let current: unknown = obj;
  for (const part of parts) {
    if (current === null || current === undefined) return [];
    current = (current as Record<string, unknown>)[part];
  }
  if (typeof current === "string") return [current];
  if (Array.isArray(current)) {
    return current.filter((v): v is string => typeof v === "string");
  }
  return [];
}

/**
 * Check resource access via auth service S2S endpoint.
 */
/**
 * The most distinct objects one call may ask to have authorized. Far above any
 * real selection; it keeps one request from asking for unbounded work.
 */
const MAX_AUTHORIZED_IDS = 10_000;

/** The distinct ids at `path` of the (not yet validated) input. */
function distinctIds({ input, path }: { input: unknown; path: string }): string[] {
  const ids = [...new Set(getNestedValues(input, path))];
  if (ids.length > MAX_AUTHORIZED_IDS) {
    throw new ORPCError("BAD_REQUEST", {
      message: `At most ${MAX_AUTHORIZED_IDS} different ids are allowed in \`${path}\`.`,
    });
  }
  return ids;
}

/**
 * The first of `resourceIds` the caller may not access at `action`, or
 * undefined when they may access all of them. Many ids are answered in
 * batches, never with one call per id, and the first batch holding a denied id
 * ends the check.
 */
async function firstInaccessibleId({
  resourceIds,
  ...params
}: Parameters<typeof getAccessibleResourceIdsViaS2S>[0]): Promise<
  string | undefined
> {
  const [onlyId] = resourceIds;
  if (onlyId !== undefined && resourceIds.length === 1) {
    const ok = await checkResourceAccessViaS2S({ ...params, resourceId: onlyId });
    return ok ? undefined : onlyId;
  }
  for (let i = 0; i < resourceIds.length; i += ACCESS_IDS_PER_CALL) {
    const batch = resourceIds.slice(i, i + ACCESS_IDS_PER_CALL);
    const accessible = new Set(
      await getAccessibleResourceIdsViaS2S({ ...params, resourceIds: batch }),
    );
    const denied = batch.find((id) => !accessible.has(id));
    if (denied !== undefined) return denied;
  }
  return undefined;
}

async function checkResourceAccessViaS2S({
  auth,
  userId,
  userType,
  resourceType,
  resourceId,
  action,
  hasGlobalAccess,
}: {
  auth: AuthService;
  userId: string;
  userType: "user" | "application";
  resourceType: string;
  resourceId: string;
  action: ObjectAccessAction;
  hasGlobalAccess: boolean;
}): Promise<boolean> {
  try {
    const result = await auth.check({
      userId,
      userType,
      objectType: resourceType,
      objectId: resourceId,
      action,
      hasGlobalAccess,
    });
    return result.hasAccess;
  } catch {
    // SECURITY: Fail-Closed — deny access when S2S check fails
    return false;
  }
}

/**
 * A request-scoped read scope. `read()` hands the scope to the handler and
 * records that it did, so the middleware can fail a `listFilter` handler that
 * never applied it.
 */
export interface ReadScopeHandle {
  read(): ReadScope;
  readonly used: boolean;
}

function createReadScopeHandle({ scope }: { scope: ReadScope }): ReadScopeHandle {
  let used = false;
  return {
    read: () => {
      used = true;
      return scope;
    },
    get used() {
      return used;
    },
  };
}

/**
 * The read scope of a `listFilter` handler: the caller's readable objects of the
 * procedure's resource type (global rule, team grants, private objects,
 * anonymous visibility, service callers). Apply it to the list query so the page
 * is filtered before limit/offset; `readScopeSql` turns it into a drizzle
 * predicate.
 */
export function readScopeOf({
  context,
}: {
  context: { readScope?: ReadScopeHandle };
}): ReadScope {
  if (!context.readScope) {
    throw new ORPCError("INTERNAL_SERVER_ERROR", {
      message:
        'readScopeOf was called on a procedure that does not declare instanceAccess: { by: "listFilter" }',
    });
  }
  return context.readScope.read();
}

/**
 * The caller's read scope over the objects ONE access rule guards, for a
 * handler that must filter by several resource types at once (and so cannot
 * declare one `listFilter` rule), e.g. GitOps provenance spanning systems,
 * health checks and SLOs, or a `{ by: "type" }` editor picker that a
 * creator-only manager may open but that must not list unreadable objects.
 * Same verdict as the `listFilter` middleware: a
 * service caller reads everything, an anonymous caller without the anonymous
 * role's rule reads nothing, otherwise the global rule plus team grants.
 * FAILS CLOSED on an auth-service error.
 */
export async function resolveCallerReadScope({
  context,
  rule,
}: {
  context: Pick<RpcContext, "auth" | "user">;
  rule: Pick<AccessRule, "qualifiedId" | "pluginId" | "resource" | "level">;
}): Promise<ReadScope> {
  const user = context.user;
  if (user?.type === "service") return UNRESTRICTED_READ_SCOPE;
  const resolved = await resolveListReadScope({
    auth: context.auth,
    rule: {
      qualifiedId: rule.qualifiedId,
      qualifiedResourceType: qualifyResourceType({ pluginId: rule.pluginId, resource: rule.resource }),
      level: rule.level,
    },
    userId: user?.id,
    userType: user?.type,
    userAccessRules: user?.accessRules ?? [],
  });
  return resolved.scope;
}

/**
 * Resolve the caller's read scope for one `listFilter` rule.
 *
 * - Anonymous: no global anonymous-role rule => nothing; otherwise every
 *   non-private object.
 * - Authenticated: global rule => everything except the team-private objects
 *   with no team grant; otherwise exactly the objects their team grants reach.
 *
 * FAILS CLOSED: an auth-service error yields the empty scope.
 */
async function resolveListReadScope({
  auth,
  rule,
  userId,
  userType,
  userAccessRules,
}: {
  auth: AuthService;
  rule: {
    qualifiedId: string;
    qualifiedResourceType: string;
    level: AccessLevel;
  };
  userId: string | undefined;
  userType: "user" | "application" | undefined;
  userAccessRules: string[];
}): Promise<{ scope: ReadScope; hasGlobalAccess: boolean }> {
  const anonymous = !userId || !userType;
  const granted = anonymous
    ? await auth.getAnonymousAccessRules()
    : userAccessRules;
  const hasGlobalAccess = isRuleGranted({
    granted,
    rule: rule.qualifiedId,
  });
  // Anonymous callers hold no team grants: without the global rule, nothing.
  if (anonymous && !hasGlobalAccess) {
    return { scope: EMPTY_READ_SCOPE, hasGlobalAccess };
  }
  try {
    const scope = await auth.resolveReadScope({
      ...(anonymous ? {} : { userId, userType }),
      objectType: rule.qualifiedResourceType,
      action: teamActionForLevel({ level: rule.level }),
      hasGlobalAccess,
    });
    return { scope, hasGlobalAccess };
  } catch {
    // SECURITY: Fail-Closed, and say so. An empty scope would read as "there is
    // nothing here" on a list.
    throw new ORPCError("SERVICE_UNAVAILABLE", {
      message: "Your access could not be checked. Try again in a moment.",
    });
  }
}

/**
 * The privacy half of an ANONYMOUS read: narrow ids the anonymous role may read
 * globally to those that are NOT team-private. Anonymous callers hold no team
 * grants, so a private object (global path closed) is never visible to them -
 * the same verdict `listAccessibleObjectIds` gives an authenticated global-rule
 * holder with no team grant. Fails CLOSED (empty) on an auth-service error.
 */
async function filterPublicIdsForAnonymous({
  auth,
  objectType,
  objectIds,
}: {
  auth: AuthService;
  objectType: string;
  objectIds: string[];
}): Promise<string[]> {
  if (objectIds.length === 0) return [];
  try {
    return await auth.filterPublicObjectIds({ objectType, objectIds });
  } catch {
    // SECURITY: Fail-Closed — hide everything when the privacy lookup fails
    return [];
  }
}

/** Whether EVERY id is visible to an anonymous caller (none is private). */
async function isAllPublicForAnonymous({
  auth,
  objectType,
  objectIds,
}: {
  auth: AuthService;
  objectType: string;
  objectIds: string[];
}): Promise<boolean> {
  const unique = [...new Set(objectIds)];
  const visible = await filterPublicIdsForAnonymous({
    auth,
    objectType,
    objectIds: unique,
  });
  return visible.length === unique.length;
}

/** Copy of `record` keeping only the keys in `keep`. */
function pickRecordKeys({
  record,
  keep,
}: {
  record: Record<string, unknown>;
  keep: ReadonlySet<string>;
}): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (keep.has(key)) picked[key] = value;
  }
  return picked;
}

/**
 * Get accessible resource IDs via auth service S2S endpoint. Throws
 * SERVICE_UNAVAILABLE when the lookup itself fails.
 */
async function getAccessibleResourceIdsViaS2S({
  auth,
  userId,
  userType,
  resourceType,
  resourceIds,
  action,
  hasGlobalAccess,
}: {
  auth: AuthService;
  userId: string;
  userType: "user" | "application";
  resourceType: string;
  resourceIds: string[];
  action: TeamAccessAction;
  hasGlobalAccess: boolean;
}): Promise<string[]> {
  if (resourceIds.length === 0) return [];

  try {
    return await auth.listAccessibleObjectIds({
      userId,
      userType,
      objectType: resourceType,
      objectIds: resourceIds,
      action,
      hasGlobalAccess,
    });
  } catch {
    // SECURITY: Fail-Closed, and say so. An empty answer would read as "there is
    // nothing here" on a page and as "you may not" on every row of a bulk write.
    throw new ORPCError("SERVICE_UNAVAILABLE", {
      message: "Your access could not be checked. Try again in a moment.",
    });
  }
}

/**
 * Decide whether an authenticated caller is *categorically* unauthorized for a
 * resource type on a list/record endpoint: they have no global access rule AND
 * hold no team grant of the required level for the type. Such a caller should
 * receive a meaningful 403 rather than a silently-emptied 200 (G11).
 *
 * Fails OPEN (returns false = "not categorically unauthorized") when the S2S
 * lookup errors: the data is already protected by the post-filter, so a
 * transient auth blip should degrade to a 200-empty response, never escalate to
 * a hard 403 for a caller who may in fact have access.
 */
async function isCategoricallyUnauthorizedViaS2S({
  auth,
  userId,
  userType,
  resourceType,
  action,
  hasGlobalAccess,
}: {
  auth: AuthService;
  userId: string;
  userType: "user" | "application";
  resourceType: string;
  action: TeamAccessAction;
  hasGlobalAccess: boolean;
}): Promise<boolean> {
  if (hasGlobalAccess) return false;
  try {
    const { hasGrant } = await auth.hasAnyTypeGrant({
      userId,
      userType,
      objectType: resourceType,
      action,
    });
    return !hasGrant;
  } catch {
    return false;
  }
}

/**
 * Structured 403 body for a categorically-unauthorized list/record read.
 * Surfaced in `ORPCError.data` so callers (and API clients) get an actionable
 * reason and the exact missing access rule instead of a silent empty payload.
 */
function resourceScopeDenied(rule: {
  resource: string;
  level: AccessLevel;
  qualifiedId: string;
  qualifiedResourceType: string;
}): ORPCError<"FORBIDDEN", unknown> {
  return new ORPCError("FORBIDDEN", {
    message: `Not authorized to ${rule.level} ${rule.qualifiedResourceType}`,
    data: {
      reason: "resource_scope_denied",
      resourceType: rule.qualifiedResourceType,
      requiredAccess: rule.level,
      missingGlobalRule: rule.qualifiedId,
      hint:
        `You have no global access to this resource type and belong to no ` +
        `team granted access. Ask an administrator to grant your team access ` +
        `or assign the '${rule.qualifiedId}' access rule.`,
    },
  });
}

// =============================================================================
// CONTRACT IMPLEMENTATION
// =============================================================================

/** True for a get / update procedure that `defineSettings` emitted. */
export function isSettingsProcedure(procedure: unknown): boolean {
  const meta = (
    procedure as { "~orpc"?: { meta?: { settings?: unknown } } } | undefined
  )?.["~orpc"]?.meta;
  return meta?.settings !== undefined;
}

/**
 * The contract without the procedures `defineSettings` emitted. The host
 * implements those from `env.registerSettings`, so a plugin's router and its
 * `implementContract` builder cover only the rest.
 */
export type WithoutSettings<C extends AnyContractRouter> = {
  [K in keyof C as C[K] extends {
    "~orpc": { meta: { settings: { id: string } } };
  }
    ? never
    : K]: C[K];
} extends infer R extends AnyContractRouter
  ? R
  : never;

/**
 * The router a plugin builds for contract `C` with {@link implementContract}
 * and hands to `rpc.registerRouter`. Annotate a router factory's return type
 * with it so the emitted declaration names this package instead of oRPC
 * internals (an inferred oRPC type is not portable in an isolated install).
 *
 * @example
 * export function createStationRouter(): ContractRouter<typeof stationContract> {
 *   const os = implementContract(stationContract);
 *   return os.router({
 *     getStation: os.getStation.handler(async ({ input }) => loadStation(input.id)),
 *     listStations: os.listStations.handler(async () => ({ items: [], total: 0 })),
 *     updateStation: os.updateStation.handler(async ({ input }) => input),
 *   });
 * }
 */
export type ContractRouter<C extends AnyContractRouter> = Router<
  WithoutSettings<C>,
  RpcContext
>;

/**
 * The ONE way to implement a plugin contract. Returns the oRPC builder with the
 * request context typed as {@link RpcContext} and the correlation and
 * authorization middleware already applied, in the right order. A router built
 * from it therefore enforces every procedure's `userType`, `access` and
 * `instanceAccess` metadata; there is no way to forget the middleware, and a
 * handler can never run for a caller the contract does not admit.
 *
 * Also available as `rpc.implement` on the `rpc` core service.
 *
 * @example
 * const os = implementContract(stationContract);
 * export const getStation = os.getStation.handler(async ({ input, context }) => {
 *   context.logger.debug(`Reading station ${input.id}`);
 *   return loadStation(input.id);
 * });
 */
export function implementContract<C extends AnyContractRouter>(
  contract: C,
): ImplementerInternal<WithoutSettings<C>, RpcContext, RpcContext> {
  // The generic contract type defers oRPC's conditional builder type, which
  // cannot be chained with `.use` until `C` is concrete. Callers see the
  // concrete type through the return annotation.
  //
  // The procedures `defineSettings` emitted are implemented by the host
  // (`env.registerSettings`), so the plugin's router never lists them.
  const own: Record<string, AnyContractProcedure> = {};
  for (const [name, procedure] of Object.entries(
    contract as unknown as Record<string, AnyContractProcedure>,
  )) {
    if (!isSettingsProcedure(procedure)) own[name] = procedure;
  }
  const builder = implement(own)
    .$context<RpcContext>()
    .use(correlationMiddleware)
    .use(autoAuthMiddleware);
  return builder as unknown as ImplementerInternal<
    WithoutSettings<C>,
    RpcContext,
    RpcContext
  >;
}

/**
 * The procedures of a router that would run without the authorization
 * middleware, by path. A router built with {@link implementContract} has none;
 * one built from oRPC's own `os` or `implement` answers everybody. Host-only.
 */
export function findUnguardedProcedures({ router }: { router: unknown }): string[] {
  const unguarded: string[] = [];
  const visit = ({ node, path }: { node: unknown; path: string[] }): void => {
    if (typeof node !== "object" || node === null) return;
    if (isLazy(node)) {
      // Its procedures cannot be inspected before a request loads them.
      unguarded.push(path.join("."));
      return;
    }
    if (isProcedure(node)) {
      const { middlewares } = node["~orpc"];
      if (!middlewares.some((entry) => (entry as unknown) === autoAuthMiddleware)) {
        unguarded.push(path.join("."));
      }
      return;
    }
    for (const [key, child] of Object.entries(node)) {
      visit({ node: child, path: [...path, key] });
    }
  };
  visit({ node: router, path: [] });
  return unguarded;
}

/** Refuse a router whose procedures would skip authorization. Host-only. */
export function assertRouterGuarded({
  pluginId,
  router,
}: {
  pluginId: string;
  router: unknown;
}): void {
  const unguarded = findUnguardedProcedures({ router });
  if (unguarded.length === 0) return;
  throw pluginError({
    code: "CSP411",
    message:
      `Plugin '${pluginId}' registered a router whose procedures would run without authorization: ${unguarded.join(", ")}. ` +
      `Build it with implementContract(contract) from @checkstack/backend-api (or rpc.implement).`,
  });
}

// =============================================================================
// RPC SERVICE INTERFACE
// =============================================================================

/**
 * Options for `registerRouter`.
 */
export interface RegisterRouterOptions {
  /**
   * Contract version this router serves, at `/api/<pluginId>/v<N>/...` and
   * `/rest/<pluginId>/v<N>/...`. Defaults to the plugin's declared
   * `pluginMetadata.apiVersion` (default 1). Register one router per version
   * to serve several versions side by side during a deprecation window. The
   * unversioned `/api/<pluginId>/...` path is always an alias of v1.
   */
  version?: number;
  /**
   * How the unversioned path answers calls written for Checkstack 0.x (see
   * `LegacyApi`). Only plugins that existed before 1.0 have one.
   */
  legacyApi?: LegacyApi;
}

/**
 * Service interface for the RPC registry.
 */
export interface RpcService {
  /**
   * Implement a plugin contract with correlation + authorization middleware
   * already applied (see {@link implementContract}). Use the returned builder
   * for the plugin's router; never compose the middleware yourself.
   */
  implement: typeof implementContract;

  /**
   * Registers an oRPC router and its contract for this plugin.
   * Routes are automatically prefixed with /api/{pluginName}/
   * The contract is used for OpenAPI generation.
   * - `router`: the oRPC router instance
   * - `contract`: the oRPC contract definition (from the `*-common` package)
   * - `version`: see {@link RegisterRouterOptions}
   */
  registerRouter<C extends AnyContractRouter>(
    args: {
      router: ContractRouter<C>;
      contract: C;
    } & RegisterRouterOptions,
  ): void;

  /**
   * Registers a raw HTTP handler for this plugin.
   * Routes are automatically prefixed with /api/{pluginName}/
   * This is useful for third-party libraries that provide their own handlers (e.g. Better Auth).
   * - `handler`: the HTTP request handler
   * - `path`: optional path within the plugin namespace (defaults to "/")
   * - `maxBodyBytes`: accept a request body up to this size on
   *   this path. A handler that sets none accepts what a contract procedure
   *   does, {@link DEFAULT_MAX_REQUEST_BODY_BYTES} (5 MiB). Set a LOWER limit
   *   for a webhook whose bodies are small. A large streaming upload (a multi-hundred-MB file) is
   *   opted into per route and never raises the ceiling of a JSON endpoint. Its
   *   handler MUST stream `req.body` (never `arrayBuffer()` / `formData()`) and
   *   verify what it receives. The host's absolute ceiling is
   *   `CHECKSTACK_MAX_UPLOAD_BYTES` (default 2 GiB).
   * - `mount`: serve the handler at a SHORT, STABLE top-level mount
   *   `/api/{segment}` that does NOT carry the plugin id (`path` is ignored).
   *   Use it for public endpoints whose URL is pasted into third-party
   *   systems (crontabs, CI pipelines) and must never change when a plugin is
   *   renamed or re-homed, e.g. push-check pings at `/api/push/{token}`.
   *   The handler receives every path under the mount (`/api/{segment}`,
   *   `/api/{segment}/...`) BEFORE platform authentication: it owns
   *   authenticating its callers. A segment can never shadow a real plugin
   *   (the plugin's own routes win) and a mount is never served on custom
   *   public-domain hosts. The segment of a plugin
   *   that does not ship with the platform starts with `<pluginId>-`.
   *   `secretPathSegments` says how many path segments
   *   directly after the mount are secrets (a token); the platform replaces
   *   them with `[redacted]` in its request logs.
   */
  registerHttpHandler(args: {
    handler: (req: Request) => Promise<Response>;
    path?: string;
    maxBodyBytes?: number;
    mount?: { segment: string; secretPathSegments?: number };
  }): void;

  /**
   * Registers a raw HTTP handler at the instance ROOT, under `/.well-known/`.
   * Unlike {@link registerHttpHandler} the path is NOT prefixed with the
   * plugin id: it serves `/.well-known/{path}` and its path-suffixed variants
   * (`/.well-known/{path}/...`), which is where standards-mandated discovery
   * documents must live (RFC 8414 OAuth AS metadata, RFC 9728 protected
   * resource metadata, OIDC discovery). The handler receives the original
   * request (unmodified URL). Never served on custom public-domain hosts.
   * Use ONLY for such discovery documents.
   * - `handler`: the HTTP request handler
   * - `path`: path relative to `/.well-known/`, e.g. `"oauth-protected-resource"`
   */
  registerWellKnownHandler(args: {
    handler: (req: Request) => Promise<Response>;
    path: string;
  }): void;
}

/**
 * The request body size every route accepts: contract procedures on `/api` and
 * `/rest`, and raw HTTP handlers that set no other one (`registerHttpHandler`
 * option `maxBodyBytes`). Move anything larger with a raw handler that streams
 * it. Small, because a body is often read and parsed before anything knows who
 * the caller is, and parsed JSON takes many times its size.
 */
export const DEFAULT_MAX_REQUEST_BODY_BYTES = 5 * 1024 * 1024;

