import { isRuleGranted, qualifyAccessRuleId } from "@checkstack/common";
import type { AuthService, RpcContext } from "@checkstack/backend-api";
import {
  incidentAccess,
  incidentResourceTypes,
  pluginMetadata,
} from "@checkstack/incident-common";

/**
 * Handler-enforced read gate for `incident.get` called with an `INC-<n>`
 * reference (pinned by `reference-access.test.ts`).
 *
 * The contract's `idParam: "id"` check runs on the RAW input, i.e. on the
 * reference string, which names no grant object. For a team-only reader that
 * check already fails closed (no grant on "INC-208"), but for a GLOBAL reader
 * it passes, which would bypass the team-private check of the real incident.
 * So once the reference resolves to an incident id, the handler re-applies
 * exactly the idParam decision to that id:
 *
 * - service: trusted;
 * - anonymous: the anonymous role holds `incident.read` (or `*`) AND the
 *   incident is not team-private;
 * - user / application: the auth service's verdict (global rule OR a team
 *   grant; team-private incidents stay hidden from non-members).
 *
 * Fails CLOSED on an auth-service error.
 */
export async function canReadIncidentById({
  user,
  auth,
  incidentId,
}: {
  user: RpcContext["user"];
  auth: Pick<
    AuthService,
    "getAnonymousAccessRules" | "filterPublicObjectIds" | "listAccessibleObjectIds"
  >;
  incidentId: string;
}): Promise<boolean> {
  if (user?.type === "service") return true;
  const readRuleId = qualifyAccessRuleId(
    pluginMetadata,
    incidentAccess.incident.read,
  );
  try {
    if (!user) {
      const anonymousRules = await auth.getAnonymousAccessRules();
      if (!isRuleGranted({ granted: anonymousRules, rule: readRuleId })) {
        return false;
      }
      const visible = await auth.filterPublicObjectIds({
        objectType: incidentResourceTypes.incident,
        objectIds: [incidentId],
      });
      return visible.includes(incidentId);
    }
    const rules = user.accessRules ?? [];
    const accessible = await auth.listAccessibleObjectIds({
      userId: user.id,
      userType: user.type,
      objectType: incidentResourceTypes.incident,
      objectIds: [incidentId],
      action: "read",
      hasGlobalAccess: isRuleGranted({ granted: rules, rule: readRuleId }),
    });
    return accessible.includes(incidentId);
  } catch {
    return false;
  }
}
