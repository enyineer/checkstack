import { describe, expect, it } from "bun:test";
import { findUnmanageableAddedSystems } from "./system-gate";

const user = { type: "user" as const, id: "u1", accessRules: [] as string[] };

function authManaging(ids: string[]) {
  return {
    listAccessibleObjectIds: async ({ objectIds }: { objectIds: string[] }) =>
      objectIds.filter((id) => ids.includes(id)),
  };
}

describe("findUnmanageableAddedSystems", () => {
  it("allows adding only systems the caller manages", async () => {
    expect(
      await findUnmanageableAddedSystems({
        user,
        auth: authManaging(["S1"]),
        previousSystemIds: [],
        nextSystemIds: ["S1", "S2"],
        hasGlobalOverride: false,
      }),
    ).toEqual(["S2"]);
  });

  it("ignores systems already on the page", async () => {
    expect(
      await findUnmanageableAddedSystems({
        user,
        auth: authManaging([]),
        previousSystemIds: ["S1"],
        nextSystemIds: ["S1"],
        hasGlobalOverride: false,
      }),
    ).toEqual([]);
  });

  it("lets the global page manager add any system", async () => {
    expect(
      await findUnmanageableAddedSystems({
        user,
        auth: authManaging([]),
        previousSystemIds: [],
        nextSystemIds: ["S9"],
        hasGlobalOverride: true,
      }),
    ).toEqual([]);
  });

  it("trusts a service and refuses anonymous callers", async () => {
    const args = {
      auth: authManaging([]),
      previousSystemIds: [],
      nextSystemIds: ["S1"],
      hasGlobalOverride: false,
    };
    expect(
      await findUnmanageableAddedSystems({ ...args, user: { type: "service" } }),
    ).toEqual([]);
    expect(
      await findUnmanageableAddedSystems({ ...args, user: undefined }),
    ).toEqual(["S1"]);
  });

  it("fails closed when the auth service errors", async () => {
    expect(
      await findUnmanageableAddedSystems({
        user,
        auth: {
          listAccessibleObjectIds: async () => {
            throw new Error("auth down");
          },
        },
        previousSystemIds: [],
        nextSystemIds: ["S1"],
        hasGlobalOverride: false,
      }),
    ).toEqual(["S1"]);
  });
});
