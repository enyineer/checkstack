/**
 * Grants the permissions the migration noted in
 * `automation_pending_rule_grants` to their service accounts, through a role
 * an administrator can see and take away again. A granted row is deleted, so
 * the grant happens once: what an administrator removes later stays removed.
 */
import { inArray } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger, InferClient } from "@checkstack/common";
import type { AuthApi } from "@checkstack/auth-common";
import { automationPendingRuleGrants } from "../schema";

export const AI_STEP_ROLE = {
  id: "automation-ai-steps",
  name: "AI steps in automations",
  description:
    "Lets a service account run the AI step of an automation. Given to the accounts that ran one before the step asked for this permission.",
};

type Schema = { automationPendingRuleGrants: typeof automationPendingRuleGrants };

export async function grantPendingRules({
  db,
  authClient,
  logger,
}: {
  db: SafeDatabase<Schema>;
  authClient: Pick<InferClient<typeof AuthApi>, "grantApplicationRules">;
  logger: Pick<Logger, "info">;
}): Promise<void> {
  const pending = await db.select().from(automationPendingRuleGrants);
  if (pending.length === 0) return;
  const applicationIds = [...new Set(pending.map((row) => row.applicationId))];
  const accessRuleIds = [...new Set(pending.map((row) => row.accessRuleId))];
  // Safe to repeat and to run on several instances at once.
  const { applicationIds: granted } = await authClient.grantApplicationRules({
    role: AI_STEP_ROLE,
    applicationIds,
    accessRuleIds,
  });
  await db
    .delete(automationPendingRuleGrants)
    .where(inArray(automationPendingRuleGrants.applicationId, applicationIds));
  if (granted.length > 0) {
    logger.info(
      `gave ${granted.length} service account(s) that run AI steps the role "${AI_STEP_ROLE.name}"`,
    );
  }
}
