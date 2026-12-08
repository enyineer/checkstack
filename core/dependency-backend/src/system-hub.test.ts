import { describe, expect, it, mock } from "bun:test";
import { buildDownstream, walkDownstream } from "./system-hub";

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
