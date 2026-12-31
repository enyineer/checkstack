import type { AuthService, AuthUser } from "@checkstack/backend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { isRuleGranted } from "@checkstack/common";
import {
  healthCheckAccess,
  healthCheckResourceTypes,
} from "@checkstack/healthcheck-common";

const QUALIFIED_CONFIGURATION_MANAGE_RULE =
  healthCheckAccess.configuration.manage.qualifiedId;
const QUALIFIED_SYSTEM_READ_RULE = `${catalogResourceTypes.system}.read`;

export type TestNowAccess =
  | { allowed: true }
  | { allowed: false; message: string };

/**
 * Handler-enforced authorization of "Test now" beyond its contract gate (the
 * contract admits anyone who may manage SOME health check, `{ by: "type" }`):
 *
 * - `existingConfigurationId` merges THAT check's stored secrets into the
 *   draft, so the caller must manage that check (the global manage rule on a
 *   check that is not private to other teams, or a team manage grant on it).
 * - `systemId` feeds the system's name and catalog metadata into templates
 *   (and so into the run output), so the caller must be able to read that
 *   system (likewise: the global read rule, or a team read grant).
 *
 * The global rule is handed to the platform's decision, never answered here: a
 * private object ignores it. Services pass. Fails CLOSED when the grant lookup errors.
 */
export async function resolveTestNowAccess({
  auth,
  user,
  existingConfigurationId,
  systemId,
}: {
  auth: Pick<AuthService, "check">;
  user: AuthUser | undefined;
  existingConfigurationId?: string;
  systemId?: string;
}): Promise<TestNowAccess> {
  if (!user) return { allowed: false, message: "Sign in to test a check." };
  if (user.type === "service") return { allowed: true };
  const rules = user.accessRules ?? [];

  try {
    if (existingConfigurationId) {
      const check = await auth.check({
        userId: user.id,
        userType: user.type,
        objectType: healthCheckResourceTypes.configuration,
        objectId: existingConfigurationId,
        action: "manage",
        hasGlobalAccess: isRuleGranted({
          granted: rules,
          rule: QUALIFIED_CONFIGURATION_MANAGE_RULE,
        }),
      });
      if (!check.hasAccess) {
        return {
          allowed: false,
          message:
            "You can only test an edit of a health check you can manage.",
        };
      }
    }
    if (systemId) {
      const check = await auth.check({
        userId: user.id,
        userType: user.type,
        objectType: catalogResourceTypes.system,
        objectId: systemId,
        action: "read",
        hasGlobalAccess: isRuleGranted({
          granted: rules,
          rule: QUALIFIED_SYSTEM_READ_RULE,
        }),
      });
      if (!check.hasAccess) {
        return {
          allowed: false,
          message: "You can only test against a system you can see.",
        };
      }
    }
  } catch {
    return {
      allowed: false,
      message: "Could not verify access for this test. Try again.",
    };
  }
  return { allowed: true };
}
