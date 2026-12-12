import type { AuthService, RealUser } from "@checkstack/backend-api";
import {
  DEFAULT_DEV_PERSONA,
  DEV_ADMIN_IDENTITY,
  identityOfPersona,
  personaFromCookieHeader,
  type DevPersona,
} from "@checkstack/common";
import { jwtService } from "./jwt";

/**
 * Dev-only auth service.
 *
 * Used by `checkstack-dev` so plugin authors don't have to deal with login
 * flows / cookie state while iterating. Which identity a request runs as is a
 * PERSONA (`--as admin|editor|viewer|guest`, switchable per request through the
 * `checkstack_dev_persona` cookie):
 *
 * - `admin` (the default) is the synthetic all-powerful `dev-user`: every
 *   registered access rule, every object check allowed.
 * - `editor` and `viewer` are REAL seeded users (see auth-backend
 *   `dev-persona-seed.ts`). They are authenticated through the PRODUCTION auth
 *   service with a user-principal token, so their roles, access rules and team
 *   memberships are enriched live from the database exactly as for a person
 *   signed in on a real instance, and every object check (`check`,
 *   `resolveReadScope`, `hasAnyTypeGrant`, `authorizeCreate`, ...) is the
 *   production relation-tuple engine. There is no parallel shortcut.
 * - `guest` is the real anonymous caller: no principal, and the anonymous
 *   role's rules from the production service.
 *
 * Only the `dev-user` admin short-circuits the object checks; every other
 * principal (including anonymous) is delegated unchanged to `productionAuth`.
 *
 * IMPORTANT: real SERVICE tokens still resolve to a `ServiceUser`. dev-auth
 * REPLACES the core auth factory, so without this passthrough every
 * backend-to-backend call (and the service-only endpoints they hit, e.g.
 * `notification.registerSubscriptionSpec` from a plugin's `afterPluginsReady`)
 * would be authenticated as the synthetic USER and 403 with "for services
 * only" - which fatally breaks app boot.
 *
 * NEVER register this in production. The runtime gates installation behind a
 * `CHECKSTACK_DEV_AUTH=true` env var that the dev server sets explicitly, and
 * refuses it when NODE_ENV=production.
 *
 * Note: app-principal tokens (automation `runAs`) fall through to the dev
 * admin unless `productionAuth` resolves them, which it does for non-admin
 * personas (the bearer path is delegated).
 */
export function createDevAuthService({
  getAllAccessRules,
  pluginId,
  productionAuth,
  persona = DEFAULT_DEV_PERSONA,
}: {
  getAllAccessRules: () => Array<{ id: string }>;
  /**
   * The plugin this auth instance is scoped to (from the service-factory
   * metadata). Used to mint S2S credentials as `{ service: pluginId }`, so
   * service-only endpoints that check the caller's plugin (e.g. subscription
   * spec ownership) accept the call - exactly like the production auth factory.
   */
  pluginId: string;
  /** The production auth service for the same plugin (the real path). */
  productionAuth: AuthService;
  /** The persona requests run as unless the switcher cookie says otherwise. */
  persona?: DevPersona;
}): AuthService {
  const devUser: RealUser = {
    type: "user",
    ...DEV_ADMIN_IDENTITY,
    accessRules: [], // populated lazily below
    roles: ["admin"],
    teamIds: [],
  };
  const isDevAdmin = (userId: string | undefined) =>
    userId === DEV_ADMIN_IDENTITY.id;

  return {
    async authenticate(request) {
      const requested = personaFromCookieHeader({
        cookieHeader: request.headers.get("cookie"),
        fallback: persona,
      });
      const authorization = request.headers.get("Authorization");
      const token = authorization?.replace("Bearer ", "");

      // A request that carries its own credentials (a service token, an API
      // key, a personal access token) is never a browser persona: the real
      // path decides, except that an admin persona keeps the dev convenience
      // of falling back to the synthetic admin for tokens nobody can verify.
      if (token) {
        const payload = await jwtService.verify(token);
        if (payload && payload.service) {
          return {
            type: "service" as const,
            pluginId: payload.service as string,
          };
        }
        if (requested !== "admin") {
          return productionAuth.authenticate(request);
        }
      }

      if (requested === "guest") return;
      const identity = identityOfPersona({ persona: requested });
      if (requested === "admin" || !identity) {
        // Grant every access rule the platform currently knows about,
        // resolved lazily so rules registered by plugins after auth
        // construction still apply.
        devUser.accessRules = getAllAccessRules().map((r) => r.id);
        return devUser;
      }

      // editor / viewer: the production authenticate, via the same
      // user-principal token a trusted caller would use. The user's CURRENT
      // roles, rules and teams are read live from the database.
      const principalToken = await jwtService.sign(
        { userPrincipal: identity.id },
        "1m",
      );
      return productionAuth.authenticate(
        new Request(request.url, {
          headers: { Authorization: `Bearer ${principalToken}` },
        }),
      );
    },
    async getCredentials() {
      // Mint a real service token (as THIS plugin) so backend-to-backend calls
      // authenticate as a SERVICE and pass service-only endpoints - including
      // those that check the caller's plugin id (e.g. subscription-spec
      // ownership) - matching production. Without this, S2S calls would carry
      // no auth, be treated as the synthetic user, and 403 on service-only
      // procedures (breaking boot).
      const token = await jwtService.sign({ service: pluginId }, "5m");
      return { headers: { Authorization: `Bearer ${token}` } };
    },
    getAnonymousAccessRules: () => productionAuth.getAnonymousAccessRules(),
    async check(params) {
      if (isDevAdmin(params.userId)) return { hasAccess: true };
      return productionAuth.check(params);
    },
    async listAccessibleObjectIds(params) {
      if (isDevAdmin(params.userId)) return params.objectIds;
      return productionAuth.listAccessibleObjectIds(params);
    },
    async resolveReadScope(params) {
      // The dev admin is implicitly all-powerful.
      if (isDevAdmin(params.userId)) return { kind: "all" as const, except: [] };
      return productionAuth.resolveReadScope(params);
    },
    filterPublicObjectIds: (params) =>
      productionAuth.filterPublicObjectIds(params),
    async hasAnyTypeGrant(params) {
      // The dev admin is never categorically denied.
      if (isDevAdmin(params.userId)) return { hasGrant: true };
      return productionAuth.hasAnyTypeGrant(params);
    },
    async hasCreateCapability(params) {
      if (isDevAdmin(params.userId)) return { hasCapability: true };
      return productionAuth.hasCreateCapability(params);
    },
    async authorizeCreate(params) {
      // The dev admin has global manage; create globally with no owning team.
      if (isDevAdmin(params.userId)) {
        return { ownerTeamId: null, isPrivate: false };
      }
      return productionAuth.authorizeCreate(params);
    },
    setOwner: (params) => productionAuth.setOwner(params),
    deleteObjectRelations: (params) =>
      productionAuth.deleteObjectRelations(params),
  };
}
