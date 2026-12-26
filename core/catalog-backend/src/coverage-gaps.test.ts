import { describe, expect, it, mock } from "bun:test";
import {
  createNoOwnerCoverageGap,
  listSystemIdsWithoutOwner,
  OWNER_LOOKUP_BATCH,
} from "./coverage-gaps";
import { SYSTEM_OBJECT_TYPE } from "./triage-scope";

const principal = { type: "service", pluginId: "triage" } as const;

const clientOwning = (owned: string[]) => ({
  getObjectOwners: mock(async ({ objectIds }: { objectType: string; objectIds: string[] }) => ({
    owners: objectIds
      .filter((id) => owned.includes(id))
      .map((id) => ({ objectId: id, teamId: "t", teamName: "T" })),
  })),
});

describe("no-owner coverage gap", () => {
  it("lists the scope's systems that no team owns", async () => {
    const authClient = clientOwning(["s1", "s3"]);
    const gap = createNoOwnerCoverageGap({ authClient });
    expect(gap.id).toBe("catalog.no-owner");
    expect(gap.label).toBe("without owning team");
    const result = await gap.describe({ systemIds: ["s1", "s2", "s3", "s4"], principal });
    // The ids, in input order: the count Home shows is their length.
    expect(result.systemIds).toEqual(["s2", "s4"]);
    expect(authClient.getObjectOwners).toHaveBeenCalledWith({
      objectType: SYSTEM_OBJECT_TYPE,
      objectIds: ["s1", "s2", "s3", "s4"],
    });
  });

  it("reports zero when everything is owned", async () => {
    const gap = createNoOwnerCoverageGap({ authClient: clientOwning(["s1"]) });
    expect((await gap.describe({ systemIds: ["s1"], principal })).systemIds).toEqual([]);
  });

  it("only looks at the given systems, in batches of 2000, with no per-system call", async () => {
    const ids = Array.from({ length: OWNER_LOOKUP_BATCH * 2 + 5 }, (_, i) => `s${i}`);
    const authClient = clientOwning([]);
    const missing = await listSystemIdsWithoutOwner({ authClient, systemIds: ids });
    expect(missing).toEqual(ids);
    expect(authClient.getObjectOwners).toHaveBeenCalledTimes(3);
  });

  it("lets a failing owner lookup surface so triage can mark the result partial", async () => {
    const gap = createNoOwnerCoverageGap({
      authClient: {
        getObjectOwners: async () => {
          throw new Error("auth down");
        },
      },
    });
    await expect(gap.describe({ systemIds: ["s1"], principal })).rejects.toThrow("auth down");
  });
});
