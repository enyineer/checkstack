import { afterEach, describe, expect, it, mock } from "bun:test";
import { SloService } from "./service";
import { notifyLinksChanged, setLinksChangedHook } from "./links-changed";

/**
 * The team-access inheritance edge reads objective -> system links from
 * `slo_objectives`. Every committed change to those links must announce
 * `linksChanged`; the set-based edge queries must group correctly.
 */
afterEach(() => setLinksChangedHook(undefined));

function serviceWith({ rows = [] as unknown[] }) {
  const db = {
    delete: () => ({ where: () => Promise.resolve() }),
    select: () => ({
      from: () => ({
        where: () => Object.assign(Promise.resolve(rows), {}),
      }),
    }),
  };
  return new SloService(db as never);
}

describe("link-change announcements", () => {
  it("fires after an objective is deleted with its system", async () => {
    const hook = mock(async () => {});
    setLinksChangedHook(hook);
    await serviceWith({}).deleteObjectivesForSystem({ systemId: "S1" });
    expect(hook).toHaveBeenCalledTimes(1);
  });

  it("fires after a single delete, and a failing hook never fails the write", async () => {
    const hook = mock(async () => {
      throw new Error("cache down");
    });
    setLinksChangedHook(hook);
    await expect(notifyLinksChanged()).resolves.toBeUndefined();
    const service = serviceWith({ rows: [{ id: "o1", systemId: "S1" }] });
    await expect(service.deleteObjective({ id: "o1" })).resolves.toBe(true);
    expect(hook).toHaveBeenCalled();
  });
});

describe("edge queries", () => {
  const rows = [
    { id: "o1", systemId: "S1" },
    { id: "o2", systemId: "S1" },
    { id: "o3", systemId: "S2" },
  ];

  it("maps each objective to its one system", async () => {
    expect(
      await serviceWith({ rows }).listSystemIdsByObjective(["o1", "o2", "o3"]),
    ).toEqual(
      new Map([
        ["o1", ["S1"]],
        ["o2", ["S1"]],
        ["o3", ["S2"]],
      ]),
    );
  });

  it("groups objectives per system", async () => {
    expect(
      await serviceWith({ rows }).listObjectiveIdsBySystems(["S1", "S2"]),
    ).toEqual(
      new Map([
        ["S1", ["o1", "o2"]],
        ["S2", ["o3"]],
      ]),
    );
  });

  it("empty input issues no query", async () => {
    const service = serviceWith({});
    expect((await service.listSystemIdsByObjective([])).size).toBe(0);
    expect((await service.listObjectiveIdsBySystems([])).size).toBe(0);
  });
});
