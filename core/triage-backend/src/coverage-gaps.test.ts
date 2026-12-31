import { describe, expect, it } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import { collectCoverageGaps, listCoverageGapSystems, orderCoverageGaps } from "./coverage-gaps";
import type { TriageCoverageGap } from "@checkstack/triage-backend-api";

const principal: AuthUser = { type: "service", pluginId: "test" };

describe("collectCoverageGaps", () => {
  it("leaves out a contributor that does not answer in time and says so", async () => {
    const warnings: string[] = [];
    const gaps: TriageCoverageGap[] = [
      { id: "fast", label: "without fast", describe: async () => ({ systemIds: ["s1"] }) },
      {
        id: "stuck",
        label: "without stuck",
        describe: () => new Promise<{ systemIds: string[] }>(() => {}),
      },
    ];
    const result = await collectCoverageGaps({
      gaps,
      systemIds: ["s1"],
      principal,
      logger: { warn: (message) => warnings.push(message) },
      scope: "all",
      listHref: "/systems",
      timeoutMs: 20,
    });
    expect(result.items.map((i) => i.id)).toEqual(["fast"]);
    expect(result.partial).toBe(true);
    expect(warnings[0]).toContain("stuck");
  });

  it("counts the affected ids and links each gap to the filtered list for the scope", async () => {
    const result = await collectCoverageGaps({
      gaps: [
        { id: "no-x", label: "without x", describe: async () => ({ systemIds: ["s1", "s3"] }) },
        { id: "none", label: "without none", describe: async () => ({ systemIds: [] }) },
      ],
      systemIds: ["s1", "s2", "s3"],
      principal,
      scope: "teams",
      environmentId: "prod",
      listHref: "/systems",
      logger: { warn: () => {} },
    });
    expect(result.items).toEqual([
      {
        id: "no-x",
        label: "without x",
        count: 2,
        href: "/systems?coverage=no-x&scope=teams&environment=prod",
      },
    ]);
  });

  it("shows no gap when the directory names no systems list to link to", async () => {
    const result = await collectCoverageGaps({
      gaps: [{ id: "a", label: "a", describe: async () => ({ systemIds: ["s1"] }) }],
      systemIds: ["s1"],
      principal,
      scope: "all",
      listHref: undefined,
      logger: { warn: () => {} },
    });
    expect(result).toEqual({ items: [], partial: false });
  });

  it("asks nobody when there is no system", async () => {
    let asked = 0;
    const result = await collectCoverageGaps({
      gaps: [{ id: "a", label: "a", describe: async () => (asked++, { systemIds: ["s1"] }) }],
      systemIds: [],
      principal,
      scope: "all",
      listHref: "/systems",
      logger: { warn: () => {} },
    });
    expect(result).toEqual({ items: [], partial: false });
    expect(asked).toBe(0);
  });
});

describe("orderCoverageGaps", () => {
  it("sorts by order, then id, without mutating the input", () => {
    const gaps = ["b", "a", "c"].map(
      (id): TriageCoverageGap => ({ id, label: id, order: id === "c" ? 1 : undefined, describe: async () => ({ systemIds: [] }) }),
    );
    expect(orderCoverageGaps(gaps).map((g) => g.id)).toEqual(["c", "a", "b"]);
    expect(gaps.map((g) => g.id)).toEqual(["b", "a", "c"]);
  });
});

describe("listCoverageGapSystems", () => {
  const gap: TriageCoverageGap = {
    id: "no-x",
    label: "without x",
    describe: async ({ systemIds }) => ({ systemIds: systemIds.filter((id) => id !== "s2") }),
  };

  it("returns the very ids the contributor counted", async () => {
    expect(await listCoverageGapSystems({ gap, systemIds: ["s1", "s2", "s3"], principal })).toEqual([
      "s1",
      "s3",
    ]);
  });

  it("asks nobody for an empty scope", async () => {
    expect(await listCoverageGapSystems({ gap, systemIds: [], principal })).toEqual([]);
  });

  it("throws on a failing or stuck contributor instead of answering an empty list", async () => {
    const failing: TriageCoverageGap = {
      id: "f",
      label: "f",
      describe: async () => {
        throw new Error("db down");
      },
    };
    await expect(listCoverageGapSystems({ gap: failing, systemIds: ["s1"], principal })).rejects.toThrow(
      "db down",
    );
    const stuck: TriageCoverageGap = {
      id: "s",
      label: "s",
      describe: () => new Promise<{ systemIds: string[] }>(() => {}),
    };
    await expect(
      listCoverageGapSystems({ gap: stuck, systemIds: ["s1"], principal, timeoutMs: 10 }),
    ).rejects.toThrow("no answer");
  });
});
