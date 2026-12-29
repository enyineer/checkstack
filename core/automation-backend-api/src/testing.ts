/**
 * Test helpers for plugins that contribute automation actions and triggers
 * (`@checkstack/automation-backend-api/testing`).
 */
import type { AccessLevel } from "@checkstack/common";
import { createRunAsAccess, type RunAsAccess } from "./run-as-access";

const RANK: Record<string, number> = { read: 0, operate: 1, manage: 2 };

/**
 * The `runAsAccess` an action or trigger gets, for a service account with the
 * given global rules (every rule by default) and team roles. It runs the real
 * decision; only the platform's stored roles are faked.
 *
 * ```ts
 * fakeRunAsAccess({ accessRules: [], roles: { "catalog.system:sys-1": "manage" } });
 * ```
 */
export function fakeRunAsAccess({
  id = "app-1",
  accessRules = ["*"],
  roles = {},
  privateObjects = [],
}: {
  id?: string;
  accessRules?: string[];
  /** The account's role per `<resource type>:<object id>`. */
  roles?: Record<string, AccessLevel>;
  /** `<resource type>:<object id>` of objects a global rule does not open. */
  privateObjects?: string[];
} = {}): RunAsAccess {
  return createRunAsAccess({
    principal: { type: "application", id, name: "Runner", accessRules },
    auth: {
      listAccessibleObjectIds: async ({
        objectType,
        objectIds,
        action,
        hasGlobalAccess,
      }) =>
        objectIds.filter((objectId) => {
          const key = `${objectType}:${objectId}`;
          const role = roles[key];
          if (role && RANK[role]! >= RANK[action]!) return true;
          return hasGlobalAccess && !privateObjects.includes(key);
        }),
    },
  });
}
