import { describe, expect, it } from "bun:test";
import {
  createResourceGatedAccessResolver,
  filterReadableByResolver,
  createRuleGatedAccessResolver,
  principalKey,
  type NotificationReadPrincipal,
  type ResourceGatedAuthClient,
  type RuleGatedAuthClient,
} from "./resource-access";

const READ = { qualifiedId: "foo.widget.read" };
const TARGET = "foo.widget";

const globalHolder: NotificationReadPrincipal = {
  kind: "user",
  userId: "global",
  userType: "user",
  accessRules: ["foo.widget.read"],
};
const manager: NotificationReadPrincipal = {
  kind: "user",
  userId: "manager",
  userType: "user",
  // A higher level of the rule counts.
  accessRules: ["foo.widget.manage"],
};
const granted: NotificationReadPrincipal = {
  kind: "user",
  userId: "granted",
  userType: "user",
  accessRules: [],
};
const nobody: NotificationReadPrincipal = {
  kind: "user",
  userId: "nobody",
  userType: "user",
  accessRules: [],
};
const unknownRules: NotificationReadPrincipal = {
  kind: "user",
  userId: "looked-up",
  userType: "user",
};
const vouchedTeam: NotificationReadPrincipal = {
  kind: "team",
  teamId: "t-vouched",
};
const grantTeam: NotificationReadPrincipal = {
  kind: "team",
  teamId: "t-grant",
};
const strangerTeam: NotificationReadPrincipal = {
  kind: "team",
  teamId: "t-stranger",
};

function ruleClient(): RuleGatedAuthClient {
  return {
    filterUsersByAccessRule: async ({ userIds }) =>
      userIds.filter((id) => id === "looked-up"),
    filterTeamsVouchedByManagers: async ({ teamIds }) => ({
      teamIds: teamIds.filter((id) => id === "t-vouched"),
    }),
  };
}

function resourceClient(): ResourceGatedAuthClient & { calls: number } {
  const client = {
    calls: 0,
    filterUsersByAccessRule: async ({ userIds }: { userIds: string[] }) =>
      userIds.filter((id) => id === "looked-up"),
    listAccessibleObjectIds: async ({
      userId,
      objectIds,
      hasGlobalAccess,
    }: {
      userId: string;
      objectIds: string[];
      hasGlobalAccess: boolean;
    }) => {
      client.calls += 1;
      if (hasGlobalAccess) return objectIds;
      return userId === "granted" ? objectIds.filter((id) => id === "w1") : [];
    },
    filterTeamReadable: async ({
      teamId,
      objectIds,
    }: {
      teamId: string;
      objectIds: string[];
    }) => ({
      readableIds:
        teamId === "t-grant" ? objectIds.filter((id) => id === "w2") : [],
    }),
  };
  return client;
}

function readable(
  result: Map<string, Set<string>>,
  principal: NotificationReadPrincipal,
): string[] {
  return [...(result.get(principalKey(principal)) ?? [])].toSorted();
}

describe("createRuleGatedAccessResolver", () => {
  const resolver = createRuleGatedAccessResolver({
    targetTypeIds: [TARGET],
    readRule: READ,
    authClient: ruleClient(),
  });

  it("allows global rule holders (a higher level counts) and looks up unknown rules", async () => {
    const result = await resolver.filterReadable({
      targetTypeId: TARGET,
      principals: [globalHolder, manager, unknownRules, nobody],
      resourceKeys: ["w1", "w2"],
    });
    expect(readable(result, globalHolder)).toEqual(["w1", "w2"]);
    expect(readable(result, manager)).toEqual(["w1", "w2"]);
    expect(readable(result, unknownRules)).toEqual(["w1", "w2"]);
    expect(readable(result, nobody)).toEqual([]);
  });

  it("lets a team read only while a manager vouches", async () => {
    const result = await resolver.filterReadable({
      targetTypeId: TARGET,
      principals: [vouchedTeam, strangerTeam],
      resourceKeys: ["w1"],
    });
    expect(readable(result, vouchedTeam)).toEqual(["w1"]);
    expect(readable(result, strangerTeam)).toEqual([]);
  });

  it("answers nothing for a target it does not govern", async () => {
    const result = await resolver.filterReadable({
      targetTypeId: "foo.other",
      principals: [globalHolder],
      resourceKeys: ["w1"],
    });
    expect(result.size).toBe(0);
  });
});

describe("createResourceGatedAccessResolver", () => {
  it("allows global holders everything, grant holders their objects, denies the rest", async () => {
    const resolver = createResourceGatedAccessResolver({
      targetTypeIds: [TARGET],
      objectType: "foo.widget",
      readRule: READ,
      authClient: resourceClient(),
    });
    const result = await resolver.filterReadable({
      targetTypeId: TARGET,
      principals: [globalHolder, manager, unknownRules, granted, nobody],
      resourceKeys: ["w1", "w2"],
    });
    expect(readable(result, globalHolder)).toEqual(["w1", "w2"]);
    expect(readable(result, manager)).toEqual(["w1", "w2"]);
    expect(readable(result, unknownRules)).toEqual(["w1", "w2"]);
    expect(readable(result, granted)).toEqual(["w1"]);
    expect(readable(result, nobody)).toEqual([]);
  });

  it("answers a team by its own grants, never by a rule", async () => {
    const resolver = createResourceGatedAccessResolver({
      targetTypeIds: [TARGET],
      objectType: "foo.widget",
      readRule: READ,
      authClient: resourceClient(),
    });
    const result = await resolver.filterReadable({
      targetTypeId: TARGET,
      principals: [grantTeam, vouchedTeam],
      resourceKeys: ["w1", "w2"],
    });
    expect(readable(result, grantTeam)).toEqual(["w2"]);
    expect(readable(result, vouchedTeam)).toEqual([]);
  });

  it("chunks object ids to the auth per-call cap", async () => {
    const client = resourceClient();
    const resolver = createResourceGatedAccessResolver({
      targetTypeIds: [TARGET],
      objectType: "foo.widget",
      readRule: READ,
      authClient: client,
    });
    const keys = Array.from({ length: 1001 }, (_, i) => `id-${i}`);
    const result = await resolver.filterReadable({
      targetTypeId: TARGET,
      principals: [globalHolder],
      resourceKeys: keys,
    });
    expect(client.calls).toBe(3);
    expect(result.get("global")?.size).toBe(1001);
  });
});

describe("filterReadableByResolver (declared principal kinds)", () => {
  const seen: string[][] = [];
  const resolver = {
    targetTypeIds: [TARGET],
    filterReadable: async ({
      principals,
      resourceKeys,
    }: {
      principals: readonly NotificationReadPrincipal[];
      resourceKeys: readonly string[];
    }) => {
      seen.push(principals.map((p) => principalKey(p)));
      return new Map(
        principals.map((p) => [principalKey(p), new Set(resourceKeys)]),
      );
    },
  };
  const team: NotificationReadPrincipal = { kind: "team", teamId: "t1" };

  it("hands a resolver that declares nothing both kinds", async () => {
    seen.length = 0;
    const result = await filterReadableByResolver({
      resolver,
      targetTypeId: TARGET,
      principals: [globalHolder, team],
      resourceKeys: ["a"],
    });
    expect(seen).toEqual([["global", "team:t1"]]);
    expect([...result.keys()]).toEqual(["global", "team:t1"]);
  });

  it("never hands a principal of an undeclared kind to the resolver and leaves it unreadable", async () => {
    seen.length = 0;
    const result = await filterReadableByResolver({
      resolver: { ...resolver, principalKinds: ["user"] },
      targetTypeId: TARGET,
      principals: [globalHolder, team],
      resourceKeys: ["a"],
    });
    expect(seen).toEqual([["global"]]);
    expect(result.has("team:t1")).toBe(false);
  });

  it("does not call the resolver at all when no principal is of a declared kind", async () => {
    seen.length = 0;
    const result = await filterReadableByResolver({
      resolver: { ...resolver, principalKinds: [] },
      targetTypeId: TARGET,
      principals: [globalHolder],
      resourceKeys: ["a"],
    });
    expect(seen).toEqual([]);
    expect(result.size).toBe(0);
  });
});
