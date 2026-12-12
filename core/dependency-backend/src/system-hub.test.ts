import { describe, expect, it, mock } from "bun:test";
import {
  buildDownstream,
  createDependencyHubContributor,
  walkDownstream,
} from "./system-hub";

// a <- b <- c <- d <- e (b depends on a, c on b, ...); f depends on a and c.
const EDGES = [
  { sourceSystemId: "b", targetSystemId: "a" },
  { sourceSystemId: "c", targetSystemId: "b" },
  { sourceSystemId: "d", targetSystemId: "c" },
  { sourceSystemId: "e", targetSystemId: "d" },
  { sourceSystemId: "f", targetSystemId: "a" },
  { sourceSystemId: "f", targetSystemId: "c" },
  // A cycle back to the anchor must not loop.
  { sourceSystemId: "a", targetSystemId: "c" },
];

const edgesTargeting = mock(async (targets: string[]) =>
  EDGES.filter((edge) => targets.includes(edge.targetSystemId)),
);

describe("walkDownstream", () => {
  it("collects transitive dependents with their shortest depth, up to max depth", async () => {
    edgesTargeting.mockClear();
    const reach = await walkDownstream({ systemId: "a", edgesTargeting });
    expect([...reach.entries()]).toEqual([
      ["b", 1],
      ["f", 1],
      ["c", 2],
      ["d", 3],
    ]);
    // One batched query per hop.
    expect(edgesTargeting).toHaveBeenCalledTimes(3);
  });

  it("stops at the system cap", async () => {
    const reach = await walkDownstream({
      systemId: "a",
      edgesTargeting,
      maxSystems: 2,
    });
    expect(reach.size).toBe(2);
  });
});

describe("buildDownstream", () => {
  it("shows readable systems and counts the rest as hidden", () => {
    const result = buildDownstream({
      depthById: new Map([
        ["b", 1],
        ["c", 2],
        ["secret", 1],
      ]),
      readable: new Set(["b", "c"]),
      names: new Map([
        ["b", "Billing"],
        ["c", "Checkout"],
      ]),
      statuses: new Map([["b", "down"]]),
    });
    expect(result).toEqual({
      items: [
        { systemId: "b", name: "Billing", status: "down", since: null, depth: 1 },
        {
          systemId: "c",
          name: "Checkout",
          status: "nodata",
          since: null,
          depth: 2,
        },
      ],
      hiddenCount: 1,
    });
  });
});

describe("createDependencyHubContributor environment scope", () => {
  const fakeDb = () => {
    let call = 0;
    return {
      select: () => ({
        from: () => ({
          where: async () =>
            call++ === 0 ? [{ sourceSystemId: "b", targetSystemId: "a" }] : [],
        }),
      }),
    } as never;
  };
  const read = async (environmentId: string | null) => {
    const seen: Array<{ systemIds: string[]; environmentId: string | null }> =
      [];
    const contributor = createDependencyHubContributor({
      db: fakeDb(),
      resolveNames: async () => new Map([["b", "Billing"]]),
      // Billing is down in prod only.
      resolveStatuses: async (args) => {
        seen.push(args);
        return new Map([
          [
            "b",
            args.environmentId === "prod" ? ("down" as const) : ("up" as const),
          ],
        ]);
      },
    });
    const result = await contributor.readSituation!({
      systemId: "a",
      environmentId,
      user: { type: "service" } as never,
      auth: {} as never,
    });
    if (!result.accessible) throw new Error("inaccessible");
    return { items: result.value.downstream?.items ?? [], seen };
  };

  it("reads downstream check health for the situation's environment", async () => {
    const prod = await read("prod");
    expect(prod.seen).toEqual([{ systemIds: ["b"], environmentId: "prod" }]);
    expect(prod.items.map((i) => i.status)).toEqual(["down"]);
    const staging = await read("staging");
    expect(staging.items.map((i) => i.status)).toEqual(["up"]);
  });

  it("reads the rollup without an environment", async () => {
    const rollup = await read(null);
    expect(rollup.seen).toEqual([{ systemIds: ["b"], environmentId: null }]);
  });
});
