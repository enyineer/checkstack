import { describe, expect, it } from "bun:test";
import { scriptPackagesAccess, scriptPackagesTarget } from "@checkstack/script-packages-common";
import { createScriptPackagesNotificationAccessResolver } from "./notification-access";

/**
 * Behaviour: a person reads vulnerability notifications with the script-packages read rule (or a higher
 * level), a team channel only while a current manager holds that rule, and
 * nobody else. There are no per-object grants to consult.
 */
describe("createScriptPackagesNotificationAccessResolver", () => {
  const rule = scriptPackagesAccess.read;
  const resolver = createScriptPackagesNotificationAccessResolver({
    authClient: {
      filterUsersByAccessRule: async ({ userIds, accessRule }) =>
        accessRule === rule.qualifiedId ? userIds.filter((id) => id === "role-holder") : [],
      filterTeamsVouchedByManagers: async ({ teamIds, accessRule }) => ({
        teamIds: accessRule === rule.qualifiedId ? teamIds.filter((id) => id === "vouched") : [],
      }),
    },
  });

  it("governs the scriptPackagesTarget target", () => {
    expect(resolver.targetTypeIds).toEqual([scriptPackagesTarget.targetTypeId]);
  });

  it("allows the global rule holder and a vouched team, denies everyone else", async () => {
    const result = await resolver.filterReadable({
      targetTypeId: scriptPackagesTarget.targetTypeId,
      principals: [
        { kind: "user", userId: "known", userType: "user", accessRules: [rule.qualifiedId] },
        { kind: "user", userId: "role-holder", userType: "user" },
        { kind: "user", userId: "other", userType: "user", accessRules: ["unrelated.thing.read"] },
        { kind: "team", teamId: "vouched" },
        { kind: "team", teamId: "stranger" },
      ],
      resourceKeys: ["k"],
    });
    expect([...result.keys()].toSorted()).toEqual(["known", "role-holder", "team:vouched"]);
  });
});
