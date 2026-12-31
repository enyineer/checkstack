import { describe, expect, it, mock } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import type { Logger } from "@checkstack/common";
import { deleteMany } from "./bulk-delete";

const run = async ({
  ids,
  authorized,
  locked = [],
  missing = [],
  failing = [],
}: {
  ids: string[];
  authorized?: string[];
  locked?: string[];
  missing?: string[];
  failing?: string[];
}) => {
  const deleteOne = mock(async (id: string) => {
    if (failing.includes(id)) throw new Error("database is away");
    return !missing.includes(id);
  });
  const { results } = await deleteMany({
    ids,
    partition: authorized && {
      authorizedIds: authorized,
      deniedIds: ids.filter((id) => !authorized.includes(id)),
    },
    kind: "System",
    lock: { isLocked: async ({ entityId }) => locked.includes(entityId) },
    deleteOne,
    logger: createMockLogger() as Logger,
  });
  return {
    statuses: Object.fromEntries(results.map((result) => [result.id, result.status])),
    touched: deleteOne.mock.calls.map(([id]) => id),
  };
};

describe("deleteMany", () => {
  it("deletes everything a holder of the global rule asks for", async () => {
    expect(await run({ ids: ["a", "b"], authorized: ["a", "b"] })).toEqual({
      statuses: { a: "deleted", b: "deleted" },
      touched: ["a", "b"],
    });
  });

  it("touches only what a team member may manage", async () => {
    expect(await run({ ids: ["mine", "theirs"], authorized: ["mine"] })).toEqual({
      statuses: { mine: "deleted", theirs: "forbidden" },
      touched: ["mine"],
    });
  });

  it("deletes nothing without proven rights", async () => {
    expect(await run({ ids: ["a", "b"] })).toEqual({
      statuses: { a: "forbidden", b: "forbidden" },
      touched: [],
    });
  });

  it("skips what is managed in Git", async () => {
    expect(await run({ ids: ["git", "b"], authorized: ["git", "b"], locked: ["git"] })).toEqual({
      statuses: { git: "managedInGit", b: "deleted" },
      touched: ["b"],
    });
  });

  it("goes on after a failure and reports what was already gone", async () => {
    const { statuses } = await run({
      ids: ["bad", "gone", "ok"],
      authorized: ["bad", "gone", "ok"],
      failing: ["bad"],
      missing: ["gone"],
    });
    expect(statuses).toEqual({ bad: "error", gone: "notFound", ok: "deleted" });
  });

  it("handles an id that is named twice once", async () => {
    expect((await run({ ids: ["a", "a"], authorized: ["a"] })).touched).toEqual(["a"]);
  });
});
