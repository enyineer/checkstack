import { describe, expect, it } from "bun:test";
import { createSystemDeletedCleanup } from "./system-deleted-cleanup";

describe("createSystemDeletedCleanup", () => {
  it("removes the links of exactly the deleted system", async () => {
    const calls: string[] = [];
    const cleanup = createSystemDeletedCleanup({
      store: {
        removeForSystem: async (systemId) => {
          calls.push(systemId);
          return 2;
        },
      },
    });
    expect(await cleanup({ systemId: "sys-gone" })).toBe(2);
    expect(calls).toEqual(["sys-gone"]);
  });

  it("is a no-op count of 0 when nothing linked the system", async () => {
    const cleanup = createSystemDeletedCleanup({
      store: { removeForSystem: async () => 0 },
    });
    expect(await cleanup({ systemId: "sys-none" })).toBe(0);
  });
});
