import { describe, expect, it } from "bun:test";
import { automationAccess, automationResourceTypes, automationTarget } from "@checkstack/automation-common";
import { createAutomationNotificationAccessResolver } from "./notification-access";

/**
 * Behaviour: Automations are team-scoped. A person reads one with the global read
 * rule (or a higher level) or a grant on it; a team channel reads one the team
 * holds a grant on; nobody else reads any.
 */
describe("createAutomationNotificationAccessResolver", () => {
  const rule = automationAccess.read;
  const objectType = automationResourceTypes.automation;
  const resolver = createAutomationNotificationAccessResolver({
    authClient: {
      filterUsersByAccessRule: async ({ userIds, accessRule }) =>
        accessRule === rule.qualifiedId ? userIds.filter((id) => id === "role-holder") : [],
      listAccessibleObjectIds: async (input) => {
        if (input.objectType !== objectType) return [];
        if (input.hasGlobalAccess) return input.objectIds;
        return input.userId === "grantee" ? input.objectIds.filter((id) => id === "a") : [];
      },
      filterTeamReadable: async (input) => ({
        readableIds:
          input.objectType === objectType && input.readRule === rule.qualifiedId && input.teamId === "granted-team"
            ? input.objectIds.filter((id) => id === "b")
            : [],
      }),
    },
  });

  it("governs the automationTarget target", () => {
    expect(resolver.targetTypeIds).toEqual([automationTarget.targetTypeId]);
  });

  it("allows global rule holders, grantees and granted teams; denies the rest", async () => {
    const result = await resolver.filterReadable({
      targetTypeId: automationTarget.targetTypeId,
      principals: [
        { kind: "user", userId: "known", userType: "user", accessRules: [rule.qualifiedId] },
        { kind: "user", userId: "role-holder", userType: "user" },
        { kind: "user", userId: "grantee", userType: "user", accessRules: [] },
        { kind: "user", userId: "other", userType: "user", accessRules: [] },
        { kind: "team", teamId: "granted-team" },
        { kind: "team", teamId: "stranger" },
      ],
      resourceKeys: ["a", "b"],
    });
    const of = (key: string) => [...(result.get(key) ?? [])].toSorted();
    expect(of("known")).toEqual(["a", "b"]);
    expect(of("role-holder")).toEqual(["a", "b"]);
    expect(of("grantee")).toEqual(["a"]);
    expect(of("other")).toEqual([]);
    expect(of("team:granted-team")).toEqual(["b"]);
    expect(of("team:stranger")).toEqual([]);
  });
});
