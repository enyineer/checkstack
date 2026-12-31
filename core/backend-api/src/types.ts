import {
  type AiReadTool,
  type AiWriteTool,
  ClientDefinition,
  InferClient,
  type ObjectAccessAction,
  type ReadScope,
  type TeamAccessAction,
} from "@checkstack/common";

/**
 * The canonical `Logger` definition lives in `@checkstack/common` so that
 * low-level packages (`@checkstack/cache-api`, `@checkstack/queue-api`) can
 * reference it without depending on `backend-api` and creating a publish-time
 * dependency cycle. Backend code imports it from here.
 */

/**
 * Raw HTTP calls to another plugin's handlers on THIS instance, with this
 * plugin's service token. There is deliberately no call that takes a URL: the
 * token grants full access and must never reach another host. For an external
 * API use `outboundNetworkRef`; for a plugin's RPC procedures use a client
 * (`clients` of `registerInit`).
 */
export interface Fetch {
  forPlugin(pluginId: string): {
    fetch(path: string, init?: RequestInit): Promise<Response>;
    get(path: string, init?: RequestInit): Promise<Response>;
    post(path: string, body?: unknown, init?: RequestInit): Promise<Response>;
    put(path: string, body?: unknown, init?: RequestInit): Promise<Response>;
    patch(path: string, body?: unknown, init?: RequestInit): Promise<Response>;
    delete(path: string, init?: RequestInit): Promise<Response>;
  };
}

/**
 * The token a request signed in with on behalf of a user.
 *  - `personal-access-token`: a token the user created under their profile.
 *  - `oauth-token`: an app the user connected (e.g. an MCP client). It is
 *    bounded by what the user granted, on every path: `accessRules` is already
 *    narrowed to it, and the RPC middleware applies it to team grants too.
 */
export type UserTokenCredential =
  | { kind: "personal-access-token"; tokenId: string }
  | {
      kind: "oauth-token";
      /** The scopes the user granted, as issued. */
      scopes: readonly string[];
      /**
       * The access rules those scopes stand for (bundles expanded), whether or
       * not the user holds them. Never contains the `*` wildcard.
       */
      grantedRules: readonly string[];
      /**
       * The strongest effect a call may have: the lower of what the user chose
       * for this connection and what the administrator allows.
       */
      maxEffect: ProcedureEffect;
    };

/** What a call does. See `ai.effect` in the contract metadata. */
export type ProcedureEffect = (AiReadTool | AiWriteTool)["effect"];

/**
 * Real user authenticated via session/token (human users).
 * Has access rules and roles from the RBAC system.
 */
export interface RealUser {
  type: "user";
  id: string;
  email?: string;
  name?: string;
  accessRules?: string[];
  roles?: string[];
  teamIds?: string[];
  /**
   * Set when a token authenticated the request; unset for the user's own
   * browser session. Refuse what only the person may do (creating another
   * credential) when it is set.
   */
  credential?: UserTokenCredential;
}

/**
 * Service user for backend-to-backend calls.
 * Trusted implicitly - no accesss/roles needed.
 */
export interface ServiceUser {
  type: "service";
  pluginId: string;
}

/**
 * External application authenticated via API key.
 * Has access rules and roles from the RBAC system like RealUser.
 */
export interface ApplicationUser {
  type: "application";
  id: string;
  name: string;
  accessRules?: string[];
  roles?: string[];
  teamIds?: string[];
}

/**
 * Discriminated union of user types.
 * Use `user.type` to discriminate between real users, services, and applications.
 */
export type AuthUser = RealUser | ServiceUser | ApplicationUser;

export interface AuthService {
  authenticate(request: Request): Promise<AuthUser | undefined>;
  /**
   * Get access rules assigned to the anonymous role.
   * Used by autoAuthMiddleware to check accesss for unauthenticated
   * users on "public" userType endpoints.
   */
  getAnonymousAccessRules(): Promise<string[]>;
  /**
   * Check if a user has access to a specific resource via team grants.
   */
  check(params: {
    userId: string;
    userType: "user" | "application";
    objectType: string;
    objectId: string;
    /** `share` is the owner-only act of granting other teams access. */
    action: ObjectAccessAction;
    hasGlobalAccess: boolean;
  }): Promise<{ hasAccess: boolean }>;
  /**
   * Filter a list of object ids of one type to those the caller can access.
   * Used for bulk filtering of list/record endpoints. Takes any number of ids.
   * THROWS when the lookup fails: a failed check is not "none of these".
   */
  listAccessibleObjectIds(params: {
    userId: string;
    userType: "user" | "application";
    objectType: string;
    objectIds: string[];
    action: TeamAccessAction;
    hasGlobalAccess: boolean;
  }): Promise<string[]>;
  /**
   * The caller's READ SCOPE over an object type (see `ReadScope`): either every
   * object except some, or an explicit id list. Backs the `listFilter`
   * instance-access mode, which hands it to the owning plugin so its list
   * query filters in the database before pagination. Omit `userId` for an
   * anonymous caller. FAILS CLOSED: an auth-service error yields an empty scope.
   */
  resolveReadScope(params: {
    userId?: string;
    userType?: "user" | "application";
    objectType: string;
    action: TeamAccessAction;
    hasGlobalAccess: boolean;
  }): Promise<ReadScope>;
  /**
   * Filter object ids of one type to those that are NOT team-private (no
   * privacy marker set via `setObjectPublic`). This is the privacy half of an
   * ANONYMOUS read: an anonymous caller holds no team grants, so it may see an
   * object only when the anonymous role holds the global rule AND the object is
   * not private. Order of `objectIds` is preserved. Backed by the shared
   * platform cache (per object type) and invalidated on every privacy change.
   * FAILS CLOSED: an auth-service error yields an empty list.
   */
  filterPublicObjectIds(params: {
    objectType: string;
    objectIds: string[];
  }): Promise<string[]>;
  /**
   * Whether the caller holds ANY team grant of the given level on a concrete
   * object of this TYPE, independent of a specific id. Lets the list/record
   * post-filter tell a categorically-unauthorized caller (no global access AND
   * no grant for the type) from one legitimately scoped to an empty subset.
   */
  hasAnyTypeGrant(params: {
    userId: string;
    userType: "user" | "application";
    objectType: string;
    action: TeamAccessAction;
    /**
     * Also count a type-level `creator` (create-capability) grant. Used by the
     * `type-scoped` instanceAccess gate so a team member who may CREATE the type
     * is authorized for its authoring utilities before owning any instance.
     */
    includeCreator?: boolean;
  }): Promise<{ hasGrant: boolean }>;
  /**
   * Whether the caller holds a type-level `creator` (create-capability) grant on
   * `objectType` for at least one of their teams. Strictly the `creator` grant -
   * an `editor`/`owner` grant on some concrete instance does NOT count (that is
   * instance manage, covered by `check`/`create.parent`). Backs the
   * `create.alsoAcceptCreatorOf` seam (sibling self-service: a caller who may
   * create type A is authorized to create type B) and the frontend `canCreate`
   * verdict, so both consult ONE definition of "can create this type".
   */
  hasCreateCapability(params: {
    userId: string;
    userType: "user" | "application";
    objectType: string;
  }): Promise<{ hasCapability: boolean }>;
  /**
   * Decide whether a caller may CREATE an object of `objectType` and which team
   * (if any) should own it. Resolves the create-authorization matrix (global
   * manage, `creator` grants, single vs multi eligible team). Throws FORBIDDEN /
   * BAD_REQUEST (with a `data.code`) when creation is not allowed or an owning
   * team must be chosen.
   */
  authorizeCreate(params: {
    userId: string;
    userType: "user" | "application";
    objectType: string;
    requestedTeamId?: string;
    hasGlobalManage: boolean;
    /** Already authorized by another gate (e.g. parent manage); only resolve the owner. */
    alreadyAuthorized?: boolean;
  }): Promise<{ ownerTeamId: string | null; isPrivate: boolean }>;
  /**
   * Record ownership of a freshly-created object: the team gets the `owner`
   * relation and, unless `isPrivate`, the `public` viewer marker (team-managed,
   * globally readable by default). Called by create handlers after the row is
   * persisted.
   */
  setOwner(params: {
    objectType: string;
    objectId: string;
    teamId: string;
    isPrivate?: boolean;
  }): Promise<void>;
  /**
   * Remove every team grant (and the privacy marker) of a deleted object. Run
   * by `autoAuthMiddleware` for procedures that declare `deletes`; best-effort,
   * never throws into the already-completed delete.
   */
  deleteObjectRelations(params: {
    objectType: string;
    objectId: string;
  }): Promise<void>;
}

/**
 * Turns an incoming request into the caller it authenticates: a session cookie
 * or token into a `RealUser`, an API key into an `ApplicationUser`, nothing
 * when the request carries no valid credentials. Published by the auth plugin
 * for the host (`hostServices.requestAuthenticator`). Not a sign-in method (see
 * `AuthStrategy` in `@checkstack/auth-backend-api`).
 */
export interface RequestAuthenticator {
  validate(request: Request): Promise<RealUser | ApplicationUser | undefined>;
}

// Runtime-plugin installer types live in ./plugin-source.ts and are
// re-exported via the package index.

/**
 * RPC Client for typed backend-to-backend communication.
 * Similar to the frontend RpcApi but with service token authentication.
 */
export interface RpcClient {
  /**
   * Get a typed RPC client for a specific plugin.
   * @param def - The client definition from the target plugin's common package
   * @returns Typed client for the plugin's RPC endpoints
   *
   * @example
   * import { AuthApi } from "@checkstack/auth-common";
   * const authClient = rpcClient.forPlugin(AuthApi);
   * const result = await authClient.getRegistrationStatus();
   */
  forPlugin<T extends ClientDefinition>(def: T): InferClient<T>;
}
