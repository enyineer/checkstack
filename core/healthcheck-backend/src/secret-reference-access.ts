import { ORPCError } from "@orpc/server";
import { isRuleGranted, qualifyAccessRuleId } from "@checkstack/common";
import type { AuthUser } from "@checkstack/backend-api";
import {
  healthCheckAccess,
  pluginMetadata,
} from "@checkstack/healthcheck-common";
import {
  authorizeSecretReferences,
  type SecretReferenceAuthorization,
} from "@checkstack/secrets-common";

/**
 * Write-time authorization for `${{ secrets.NAME }}` references in a health
 * check configuration (strategy config + collector configs, including a
 * collector's `secretEnv`). Delegates the decision to the secrets platform's
 * pure `authorizeSecretReferences` and supplies the health-check verdict of
 * "caller holds the GLOBAL configuration manage rule".
 *
 * Handler-enforced (no instanceAccess mode can express it); pinned by
 * `secret-reference-access.test.ts` and surfaced via `accessNote` on the
 * create/update/createAndAssign procedures.
 */

const QUALIFIED_MANAGE_RULE = qualifyAccessRuleId(
  pluginMetadata,
  healthCheckAccess.configuration.manage,
);

/**
 * Does the caller hold the GLOBAL configuration manage rule? Wildcard admins
 * and trusted services do; a team-scoped manager (grant only) does not.
 */
export function hasGlobalConfigurationManage(
  user: AuthUser | undefined,
): boolean {
  if (!user) return false;
  if (user.type === "service") return true;
  const rules = user.accessRules ?? [];
  return isRuleGranted({ granted: rules, rule: QUALIFIED_MANAGE_RULE });
}

/** The reference-bearing parts of a configuration (stored or incoming). */
export interface ConfigSecretSurface {
  config?: unknown;
  collectors?: unknown;
}

/** PURE decision for a configuration write. */
export function resolveConfigSecretReferenceAccess({
  user,
  previous,
  next,
}: {
  user: AuthUser | undefined;
  previous: ConfigSecretSurface | undefined;
  next: ConfigSecretSurface;
}): SecretReferenceAuthorization {
  return authorizeSecretReferences({
    principal: user,
    holdsGlobalManage: hasGlobalConfigurationManage(user),
    previous: previous
      ? { config: previous.config, collectors: previous.collectors }
      : undefined,
    next: { config: next.config, collectors: next.collectors },
  });
}

/** Throwing wrapper used by the router: FORBIDDEN naming the secret(s). */
export function assertConfigSecretReferencesAllowed(args: {
  user: AuthUser | undefined;
  previous: ConfigSecretSurface | undefined;
  next: ConfigSecretSurface;
}): void {
  const verdict = resolveConfigSecretReferenceAccess(args);
  if (!verdict.allowed) {
    throw new ORPCError("FORBIDDEN", {
      message: verdict.message,
      data: { secretNames: verdict.secretNames },
    });
  }
}
