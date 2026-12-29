import { filterReadableObjectIds } from "@checkstack/backend-api";
import { qualifyResourceType } from "@checkstack/common";
import type { DashboardWallViewDeps } from "./wall-view";

/**
 * Narrow ids to those the link's creator may read. The snapshot readers fetch
 * with trusted access and anyone with the URL sees the result, so this is the
 * full per-object decision: a global rule does not open an object that is
 * private to a team.
 */
export function createWallGate({
  auth,
}: {
  auth: Parameters<typeof filterReadableObjectIds>[0]["auth"];
}): DashboardWallViewDeps["gate"] {
  return async ({ principal, accessRule, resourceType, ids }) => {
    const readable = await filterReadableObjectIds({
      user: principal,
      auth,
      objectType:
        resourceType ??
        qualifyResourceType({
          pluginId: accessRule.pluginId,
          resource: accessRule.resource,
        }),
      rule: accessRule,
      ids,
    });
    return ids.filter((id) => readable.has(id));
  };
}
