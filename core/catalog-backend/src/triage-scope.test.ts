import { describe, expect, mock, test } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import { createGuestPrincipal } from "@checkstack/triage-backend-api";
import {
  createTeamsTriageScope,
  createTriageSystemDirectory,
  SYSTEM_OBJECT_TYPE,
  type TriageAuthClient,
} from "./triage-scope";

const authClient = (): TriageAuthClient => ({
  listObjectsForTeams: mock(async () => ({ objectIds: ["s1", "s2"] })),
  getObjectOwners: mock(async () => ({
    owners: [{ objectId: "s1", teamId: "t1", teamName: "Payments" }],
  })),
  // Team grants allow s1 only; a global holder sees all.
  listAccessibleObjectIds: mock(async ({ objectIds, hasGlobalAccess }) =>
    hasGlobalAccess ? objectIds : objectIds.filter((id: string) => id === "s1"),
  ),
  // s2 is team-private.
  listPrivateObjectIds: mock(async () => ["s2"]),
});

const reader = {
  listSystemNames: async ({ systemIds }: { systemIds: string[] }) =>
    systemIds
      .filter((id) => id !== "gone")
      .map((id) => ({ id, name: `System ${id}` })),
  listAllSystemIds: async () => ["s1", "s2", "s3"],
};

describe("teams triage scope", () => {
  test("resolves the systems the principal's teams own or edit", async () => {
    const client = authClient();
    const scope = createTeamsTriageScope({ authClient: client });
    expect(scope.scope).toBe("catalog.teams");
    expect(scope.aliases).toEqual(["teams"]);
    expect(
      await scope.resolveSystemIds({
        principal: { type: "user", id: "u", teamIds: ["t1"] },
      }),
    ).toEqual({ kind: "systems", systemIds: ["s1", "s2"] });
    expect(client.listObjectsForTeams).toHaveBeenCalledWith({
      objectType: SYSTEM_OBJECT_TYPE,
      teamIds: ["t1"],
      relations: ["owner", "editor"],
    });
  });

  test("a principal without teams has no teams scope", async () => {
    const client = authClient();
    const scope = createTeamsTriageScope({ authClient: client });
    for (const principal of [
      { type: "user", id: "u", teamIds: [] },
      { type: "user", id: "u" },
      { type: "service", pluginId: "x" },
    ] as AuthUser[]) {
      expect(await scope.resolveSystemIds({ principal })).toEqual({
        kind: "unavailable",
      });
    }
    expect(client.listObjectsForTeams).not.toHaveBeenCalled();
  });
});

describe("triage system directory", () => {
  test("describes systems with route and owner team", async () => {
    const directory = createTriageSystemDirectory({
      reader,
      authClient: authClient(),
    });
    expect(
      await directory.describeSystems({ systemIds: ["s1", "s2", "gone"] }),
    ).toEqual([
      {
        id: "s1",
        name: "System s1",
        href: "/systems/s1",
        ownerTeam: { id: "t1", name: "Payments" },
        ownerSource: "owner",
      },
      {
        id: "s2",
        name: "System s2",
        href: "/systems/s2",
        ownerTeam: null,
        ownerSource: null,
      },
    ]);
  });

  test("falls back to an editor team when no team owns the system, in ONE batched read", async () => {
    const client = authClient();
    client.getObjectOwners = mock(async () => ({
      owners: [
        { objectId: "s1", teamId: "t1", teamName: "Payments", relation: "owner" as const },
        { objectId: "s2", teamId: "t2", teamName: "Edge", relation: "editor" as const },
      ],
    }));
    const directory = createTriageSystemDirectory({ reader, authClient: client });
    const described = await directory.describeSystems({ systemIds: ["s1", "s2", "s3"] });
    expect(described.map((d) => [d.id, d.ownerTeam?.name ?? null, d.ownerSource])).toEqual([
      ["s1", "Payments", "owner"],
      ["s2", "Edge", "editor"],
      ["s3", null, null],
    ]);
    expect(client.getObjectOwners).toHaveBeenCalledTimes(1);
    expect(client.getObjectOwners).toHaveBeenCalledWith({
      objectType: SYSTEM_OBJECT_TYPE,
      objectIds: ["s1", "s2", "s3"],
      fallbackToEditors: true,
    });
  });

  test("counts readable systems through the auth engine", async () => {
    const directory = createTriageSystemDirectory({
      reader,
      authClient: authClient(),
    });
    const count = (principal: AuthUser) =>
      directory.countReadableSystems?.({ principal });
    expect(
      await count({
        type: "user",
        id: "g",
        accessRules: ["catalog.system.read"],
      }),
    ).toBe(3);
    expect(await count({ type: "user", id: "t", accessRules: [] })).toBe(1);
    expect(await count({ type: "service", pluginId: "x" })).toBe(3);
  });

  test("lists readable system ids per principal (wall scope and wall-link gate)", async () => {
    const directory = createTriageSystemDirectory({
      reader,
      authClient: authClient(),
    });
    const list = (principal: AuthUser) =>
      directory.listReadableSystemIds?.({ principal });
    expect(
      await list({ type: "user", id: "g", accessRules: ["catalog.system.read"] }),
    ).toEqual(["s1", "s2", "s3"]);
    expect(await list({ type: "user", id: "t", accessRules: [] })).toEqual(["s1"]);
    expect(await list({ type: "service", pluginId: "x" })).toEqual(["s1", "s2", "s3"]);
  });

  test("a guest reads every non-private system only when the Anonymous role holds system read", async () => {
    const client = authClient();
    const directory = createTriageSystemDirectory({ reader, authClient: client });
    const withRule = createGuestPrincipal({
      accessRules: ["catalog.system.read"],
    });
    expect(await directory.listReadableSystemIds?.({ principal: withRule })).toEqual([
      "s1",
      "s3",
    ]);
    expect(await directory.countReadableSystems?.({ principal: withRule })).toBe(2);
    // No rule in the Anonymous role: nothing, and no team lookup is made.
    const withoutRule = createGuestPrincipal({ accessRules: [] });
    expect(
      await directory.listReadableSystemIds?.({ principal: withoutRule }),
    ).toEqual([]);
    // A guest never goes through the per-user grant lookup.
    expect(client.listAccessibleObjectIds).not.toHaveBeenCalled();
  });

  test("lists the systems a set of teams owns or edits (a wall link's team scope)", async () => {
    const client = authClient();
    const directory = createTriageSystemDirectory({ reader, authClient: client });
    expect(await directory.listSystemIdsForTeams?.({ teamIds: ["t1"] })).toEqual([
      "s1",
      "s2",
    ]);
    expect(await directory.listSystemIdsForTeams?.({ teamIds: [] })).toEqual([]);
    expect(client.listObjectsForTeams).toHaveBeenCalledTimes(1);
  });

  test("lists the systems in an environment only when the reader can", async () => {
    const withEnv = createTriageSystemDirectory({
      reader: {
        ...reader,
        listSystemIdsInEnvironment: async ({ environmentId }) =>
          environmentId === "prod" ? ["s1", "s3"] : [],
      },
      authClient: authClient(),
    });
    expect(
      await withEnv.listSystemIdsInEnvironment?.({ environmentId: "prod" }),
    ).toEqual(["s1", "s3"]);
    const without = createTriageSystemDirectory({
      reader,
      authClient: authClient(),
    });
    expect(without.listSystemIdsInEnvironment).toBeUndefined();
  });
});
