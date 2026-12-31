import { describe, expect, it, mock } from "bun:test";
import type { ResourceResolver } from "@checkstack/backend-api";
import { defineAccessRule } from "@checkstack/common";
import { createReadableIds, decideGlobalRead } from "./read-access";

/** A resolver whose read rule is `<pluginId>.<resource>.read`. */
const readRuleOf = (qualifiedId: string) => {
  const [pluginId = "x", resource = "y"] = qualifiedId.split(".");
  return defineAccessRule({ plugin: { pluginId }, label: "Test", labelPlural: "Tests", resource, level: "read", description: "Read" });
};
const resolver = (readAccessRuleId?: string): ResourceResolver => ({
  readAccess: readAccessRuleId === undefined ? undefined : readRuleOf(readAccessRuleId),
  resolve: async () => new Map(),
  search: async () => ({ items: [] }),
});

describe("decideGlobalRead", () => {
  it("is undefined when the resolver names no read rule", () => {
    expect(
      decideGlobalRead({ accessRules: ["*"], readAccessRuleId: undefined }),
    ).toBeUndefined();
  });

  it("is true for the wildcard or the exact rule, false otherwise", () => {
    const rule = "catalog.system.read";
    expect(decideGlobalRead({ accessRules: ["*"], readAccessRuleId: rule })).toBe(true);
    expect(decideGlobalRead({ accessRules: [rule], readAccessRuleId: rule })).toBe(true);
    expect(decideGlobalRead({ accessRules: ["other"], readAccessRuleId: rule })).toBe(false);
  });
});

describe("createReadableIds", () => {
  const user = { type: "user" as const, id: "u1", accessRules: [] };

  it("fails closed without a read rule, for services and anonymous callers", async () => {
    const listAccessibleObjectIds = mock(async () => ["a"]);
    const auth = { listAccessibleObjectIds };
    const args = { resourceType: "x.y", ids: ["a"] };
    expect(
      await createReadableIds({ auth, user })({ ...args, resolver: resolver() }),
    ).toEqual([]);
    expect(
      await createReadableIds({ auth, user: { type: "service", pluginId: "p" } })({
        ...args,
        resolver: resolver("x.y.read"),
      }),
    ).toEqual([]);
    expect(
      await createReadableIds({ auth, user: undefined })({
        ...args,
        resolver: resolver("x.y.read"),
      }),
    ).toEqual([]);
    expect(listAccessibleObjectIds).not.toHaveBeenCalled();
  });

  it("throws when the auth service errors, never an empty answer", async () => {
    const auth = {
      listAccessibleObjectIds: async () => {
        throw new Error("down");
      },
    };
    await expect(
      createReadableIds({ auth, user })({
        resourceType: "x.y",
        resolver: resolver("x.y.read"),
        ids: ["a"],
      }),
    ).rejects.toThrow("down");
  });

  it("returns the ids the auth service grants", async () => {
    const auth = {
      listAccessibleObjectIds: async ({ objectIds }: { objectIds: string[] }) =>
        objectIds.filter((id) => id === "a"),
    };
    expect(
      await createReadableIds({ auth, user })({
        resourceType: "x.y",
        resolver: resolver("x.y.read"),
        ids: ["a", "b"],
      }),
    ).toEqual(["a"]);
  });
});
