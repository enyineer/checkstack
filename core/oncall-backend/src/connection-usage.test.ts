import { describe, expect, it } from "bun:test";
import type { SafeDatabase } from "@checkstack/backend-api";
import { oncallAccess } from "@checkstack/oncall-common";
import { createOncallConnectionUsages } from "./connection-usage";
import * as schema from "./schema";

describe("on-call things that use a connection", () => {
  const db = {
    select: () => ({
      from: (table: unknown) => ({
        where: async () =>
          table === schema.schedules
            ? [{ id: "s1", name: "Platform primary" }]
            : [{ id: "t1", name: "Opsgenie" }],
      }),
    }),
  } as unknown as SafeDatabase<typeof schema>;
  const usages = createOncallConnectionUsages({ db });

  it("are the schedules read through it and the tools that get the alerts", async () => {
    const found = await Promise.all(usages.map((usage) => usage.listUses({ connectionId: "c1" })));
    expect(found.flat().map((use) => use.objectName)).toEqual(["Platform primary", "Opsgenie"]);
    expect(found[0]![0]!.href).toContain("s1");
  });

  it("are named only to people who may read them in on-call", () => {
    expect(usages.map((usage) => usage.access.rule)).toEqual([
      oncallAccess.schedule.read,
      oncallAccess.policy.manage,
    ]);
  });
});
