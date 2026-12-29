import { ORPCError } from "@orpc/server";
import { isRuleGranted, type ProcedureMetadata } from "@checkstack/common";
import type { AuthService, AuthUser, ProcedureEffect } from "./types";

/**
 * What a DELEGATED credential may do: a request a token made on a person's
 * behalf (`RealUser.credential`), as opposed to the person's own signed-in
 * session.
 *
 * The user's roles are already narrowed to an OAuth token's scopes in
 * `accessRules`, but their TEAM roles are resolved from the user id, so the
 * scopes have to be applied to them separately. That happens here, once, for the
 * middleware's own checks and for every check a handler makes through
 * `context.auth`. An application or a service acts for itself and is never
 * bounded here.
 */

const EFFECT_RANK: Record<ProcedureEffect, number> = {
  read: 0,
  mutate: 1,
  destructive: 2,
};

function oauthCredentialOf(user: AuthUser | undefined) {
  if (user?.type !== "user" || user.credential?.kind !== "oauth-token") return;
  return user.credential;
}

/** Whether a token, not the person's own session, made the request. */
export function isDelegatedCaller(user: AuthUser | undefined): boolean {
  return user?.type === "user" && user.credential !== undefined;
}

/**
 * Whether what the user granted this credential includes `rule` (a qualified
 * rule id, e.g. `catalog.system.manage`). It says nothing about whether the
 * user holds the rule. Always true for a caller without an OAuth token.
 *
 * Call it before trusting a team grant that was looked up by user id outside
 * `context.auth` (through a service client).
 */
export function credentialCoversRule({
  user,
  rule,
}: {
  user: AuthUser | undefined;
  rule: string;
}): boolean {
  const credential = oauthCredentialOf(user);
  return !credential || isRuleGranted({ granted: credential.grantedRules, rule });
}

/** Whether the credential may be used for a call with this effect. */
export function credentialAllowsEffect({
  user,
  effect,
}: {
  user: AuthUser | undefined;
  effect: ProcedureEffect;
}): boolean {
  const credential = oauthCredentialOf(user);
  return (
    !credential || EFFECT_RANK[effect] <= EFFECT_RANK[credential.maxEffect]
  );
}

/**
 * The effect of a procedure, from its contract. A read-effect POST (a validate
 * call) is a read. A write without a declared effect counts as the strongest it
 * can be, so forgetting to classify one never lets a limited token through; one
 * that a hand-written tool covers is a change, because those tools create and
 * edit.
 */
export function procedureEffect({
  meta,
  method,
}: {
  meta: Pick<ProcedureMetadata, "ai" | "operationType" | "deletes">;
  /** The REST verb of the procedure's route, when it sets one. */
  method?: string;
}): ProcedureEffect {
  const { ai } = meta;
  if (ai && "effect" in ai) return ai.effect;
  if (meta.operationType === "query") return "read";
  if (meta.deletes || method === "DELETE") return "destructive";
  return ai && "handTool" in ai ? "mutate" : "destructive";
}

/**
 * Refuse a call its delegated credential may not make, before any access rule
 * or team role of the user is looked at. A no-op for every other caller.
 */
export function assertCredentialAllowsCall({
  user,
  meta,
  method,
}: {
  user: AuthUser | undefined;
  meta: ProcedureMetadata | undefined;
  method?: string;
}): void {
  if (!meta || !isDelegatedCaller(user)) return;
  if (meta.interactiveOnly) {
    throw new ORPCError("FORBIDDEN", {
      message:
        "Only you can do this, signed in to Checkstack. An access token or a connected app cannot.",
      data: { reason: "interactive_session_required" },
    });
  }
  const effect = procedureEffect({ meta, method });
  if (!credentialAllowsEffect({ user, effect })) {
    throw new ORPCError("FORBIDDEN", {
      message:
        effect === "destructive"
          ? "This connection may not delete or revoke anything."
          : "This connection may only read.",
      data: { reason: "connection_write_level", effect },
    });
  }
  // The `object` mode authorizes by the object named in the input; its own rule
  // is only the administrator override. The bounded auth service applies the
  // object type's rule instead.
  if (meta.instanceAccess?.by === "object") return;
  for (const rule of meta.access) {
    if (credentialCoversRule({ user, rule: rule.qualifiedId })) continue;
    throw new ORPCError("FORBIDDEN", {
      message: `This connection was not given access to ${rule.qualifiedId}.`,
      data: { reason: "connection_scope", missingRule: rule.qualifiedId },
    });
  }
}

/**
 * The auth service as this caller may use it. For an OAuth token, a team role
 * on an object of type `T` counts at an action only when the token was granted
 * the rule `T.<action>` (`share` needs `T.manage`), the same rule the caller
 * would need globally. Questions about other principals pass through unchanged.
 */
export function boundAuthToCredential({
  auth,
  user,
}: {
  auth: AuthService;
  user: AuthUser | undefined;
}): AuthService {
  if (user?.type !== "user" || !oauthCredentialOf(user)) return auth;
  const outOfScope = ({
    userId,
    objectType,
    action,
  }: {
    userId: string | undefined;
    objectType: string;
    action: "read" | "operate" | "manage" | "share";
  }): boolean =>
    userId === user.id &&
    !credentialCoversRule({
      user,
      rule: `${objectType}.${action === "share" ? "manage" : action}`,
    });
  return {
    authenticate: (request) => auth.authenticate(request),
    getAnonymousAccessRules: () => auth.getAnonymousAccessRules(),
    check: async (params) =>
      outOfScope(params) ? { hasAccess: false } : auth.check(params),
    listAccessibleObjectIds: async (params) =>
      outOfScope(params) ? [] : auth.listAccessibleObjectIds(params),
    resolveReadScope: async (params) =>
      outOfScope({ ...params, userId: params.userId })
        ? { kind: "ids", ids: [] }
        : auth.resolveReadScope(params),
    filterPublicObjectIds: (params) => auth.filterPublicObjectIds(params),
    hasAnyTypeGrant: async (params) =>
      outOfScope(params) ? { hasGrant: false } : auth.hasAnyTypeGrant(params),
    // Creating is at least an `operate`-level change of the type.
    hasCreateCapability: async (params) =>
      outOfScope({ ...params, action: "operate" })
        ? { hasCapability: false }
        : auth.hasCreateCapability(params),
    authorizeCreate: async (params) => {
      if (outOfScope({ ...params, action: "operate" })) {
        throw new ORPCError("FORBIDDEN", {
          message: `This connection may not create ${params.objectType}.`,
          data: { reason: "connection_scope" },
        });
      }
      return auth.authorizeCreate(params);
    },
    setOwner: (params) => auth.setOwner(params),
    deleteObjectRelations: (params) => auth.deleteObjectRelations(params),
  };
}
