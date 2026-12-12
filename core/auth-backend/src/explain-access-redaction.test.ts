import { describe, expect, it } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import {
  createCallerReadableIds,
  objectNamesForCaller,
} from "./explain-access-handler";

/**
 * L6: `auth.explainAccess` must not name objects or attached systems the
 * CALLER cannot read, whatever principal it explains.
 */
describe("objectNamesForCaller", () => {
  const objectNames = new Map([["obj-1", "Payments DB check"]]);
  const parentNames = new Map([
    ["sys-a", "Payments"],
    ["sys-b", "Secret project"],
  ]);

  it("names a readable object and readable attached systems", () => {
    expect(
      objectNamesForCaller({
        objectId: "obj-1",
        parentIds: ["sys-a"],
        readable: { object: new Set(["obj-1"]), parents: new Set(["sys-a"]) },
        objectNames,
        parentNames,
      }),
    ).toEqual({
      objectName: "Payments DB check",
      parents: [{ id: "sys-a", name: "Payments" }],
    });
  });

  it("keeps only the typed id for an unreadable object and hides unreadable systems' ids and names", () => {
    const named = objectNamesForCaller({
      objectId: "obj-1",
      parentIds: ["sys-a", "sys-b"],
      readable: { object: new Set(), parents: new Set(["sys-a"]) },
      objectNames,
      parentNames,
    });
    expect(named.objectName).toBe("obj-1");
    expect(named.parents).toEqual([
      { id: "sys-a", name: "Payments" },
      { id: "", name: "hidden system 1" },
    ]);
    expect(JSON.stringify(named)).not.toContain("Secret project");
    expect(JSON.stringify(named)).not.toContain("sys-b");
  });
});

describe("createCallerReadableIds", () => {
  type ListArgs = {
    objectType: string;
    candidateIds: string[];
    userTeamIds: string[];
    action: string;
    hasGlobalAccess: boolean;
  };
  // Team "t1" may read "sys-a"; a global read rule reads every id.
  const tupleStore = {
    listAccessibleObjectIds: async (args: ListArgs) =>
      args.hasGlobalAccess
        ? args.candidateIds
        : args.candidateIds.filter(
            (id) => id === "sys-a" && args.userTeamIds.includes("t1"),
          ),
  };
  const ids = ["sys-a", "sys-b"];
  const read = async (caller: AuthUser | undefined, callerTeamIds: string[] = []) =>
    [
      ...(await createCallerReadableIds({
        tupleStore: tupleStore as never,
        caller,
        callerTeamIds,
      })({ objectType: "catalog.system", ids })),
    ].sort();

  it("a global read-rule holder reads every id", async () => {
    expect(
      await read({ type: "user", id: "u", accessRules: ["catalog.system.read"] }),
    ).toEqual(ids);
  });

  it("a team-grant holder reads only granted ids", async () => {
    expect(await read({ type: "user", id: "u", accessRules: [] }, ["t1"])).toEqual([
      "sys-a",
    ]);
  });

  it("a caller with neither reads nothing (even one allowed to explain others)", async () => {
    expect(
      await read({ type: "user", id: "u", accessRules: ["auth.roles.read", "auth.users.read"] }),
    ).toEqual([]);
    expect(await read(undefined)).toEqual([]);
  });

  it("a service reads everything", async () => {
    expect(await read({ type: "service", pluginId: "ai" })).toEqual(ids);
  });
});
