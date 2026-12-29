import { afterEach, describe, expect, it, mock } from "bun:test";
import { HealthCheckService } from "./service";
import { notifyLinksChanged, setLinksChangedHook } from "./links-changed";

/**
 * The team-access inheritance edge reads configuration -> system links from
 * `system_health_checks`. Every committed change to those links must announce
 * `linksChanged`; the set-based edge queries must group correctly.
 */
afterEach(() => setLinksChangedHook(undefined));

function serviceWith({ rows = [] as unknown[] }) {
  const db = {
    insert: () => ({
      values: () => ({ onConflictDoUpdate: () => Promise.resolve() }),
    }),
    delete: () => ({
      where: () => Object.assign(Promise.resolve(), { returning: async () => [] }),
    }),
    select: () => ({
      from: () => ({
        where: () =>
          // `.for("update")` row locks inside the assignment transaction.
          Object.assign(Promise.resolve(rows), { for: () => Promise.resolve(rows) }),
      }),
    }),
    transaction: <T,>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };
  return new HealthCheckService(db as never, {} as never, {} as never);
}

describe("link-change announcements", () => {
  it("fires after assign, unassign and system removal", async () => {
    const hook = mock(async () => {});
    setLinksChangedHook(hook);
    const service = serviceWith({});
    await service.associateSystem({ systemId: "S1", configurationId: "c1" });
    await service.disassociateSystem("S1", "c1");
    await service.removeAllSystemAssociations("S1");
    expect(hook).toHaveBeenCalledTimes(3);
  });

  it("a failing hook never fails the write", async () => {
    setLinksChangedHook(async () => {
      throw new Error("cache down");
    });
    await expect(notifyLinksChanged()).resolves.toBeUndefined();
    await expect(
      serviceWith({}).disassociateSystem("S1", "c1"),
    ).resolves.toBeUndefined();
  });
});

describe("edge queries", () => {
  it("groups assigned systems per configuration and configurations per system", async () => {
    const service = serviceWith({
      rows: [
        { configurationId: "c1", systemId: "S1" },
        { configurationId: "c1", systemId: "S2" },
        { configurationId: "c2", systemId: "S2" },
      ],
    });
    expect(await service.listSystemIdsByConfiguration(["c1", "c2"])).toEqual(
      new Map([
        ["c1", ["S1", "S2"]],
        ["c2", ["S2"]],
      ]),
    );
    const bySystem = serviceWith({
      rows: [
        { systemId: "S1", configurationId: "c1" },
        { systemId: "S2", configurationId: "c1" },
        { systemId: "S2", configurationId: "c2" },
      ],
    });
    expect(await bySystem.listConfigurationIdsBySystems(["S1", "S2"])).toEqual(
      new Map([
        ["S1", ["c1"]],
        ["S2", ["c1", "c2"]],
      ]),
    );
  });

  it("empty input issues no query", async () => {
    const service = serviceWith({});
    expect((await service.listSystemIdsByConfiguration([])).size).toBe(0);
    expect((await service.listConfigurationIdsBySystems([])).size).toBe(0);
  });
});
