import { describe, expect, it } from "bun:test";
import { telemetrySourceResource, telemetrySourceTarget } from "@checkstack/telemetry-common";
import { createTelemetrySourceNotificationAccessResolver } from "./notification-access";

/**
 * Behaviour: Telemetry sources are team-scoped. A person reads one with the global read
 * rule (or a higher level) or a grant on it; a team channel reads one the team
 * holds a grant on; nobody else reads any.
 */
describe("createTelemetrySourceNotificationAccessResolver", () => {
  const rule = telemetrySourceResource.rules.read;
  const objectType = telemetrySourceResource.type;
  const resolver = createTelemetrySourceNotificationAccessResolver({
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

  it("governs the telemetrySourceTarget target", () => {
    expect(resolver.targetTypeIds).toEqual([telemetrySourceTarget.targetTypeId]);
  });

  it("allows global rule holders, grantees and granted teams; denies the rest", async () => {
    const result = await resolver.filterReadable({
      targetTypeId: telemetrySourceTarget.targetTypeId,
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
