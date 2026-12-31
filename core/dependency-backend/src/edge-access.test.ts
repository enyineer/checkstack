import { describe, expect, it } from "bun:test";
import {
  authorizeTargetSystem,
  canReadTargetSystem,
  edgeBelongsToSystem,
  filterEdgesToReadable,
  readableEndpointIds,
} from "./edge-access";

/** Fake auth: `granted` are ids readable via team grant, `pub` via global rule. */
function makeAuth({
  granted = [] as string[],
  pub = [] as string[],
  anonymousRules = [] as string[],
  /** Team-private system ids (hidden from anonymous callers). */
  priv = [] as string[],
  /** Ids the caller may MANAGE (the read set is `granted` + `pub`). */
  manageable = [] as string[],
} = {}) {
  return {
    getAnonymousAccessRules: async () => anonymousRules,
    filterPublicObjectIds: async ({ objectIds }: { objectIds: string[] }) =>
      objectIds.filter((id) => !priv.includes(id)),
    listAccessibleObjectIds: async ({
      objectIds,
      hasGlobalAccess,
      action,
    }: {
      objectIds: string[];
      hasGlobalAccess: boolean;
      action?: string;
    }) =>
      objectIds.filter((id) =>
        action === "manage"
          ? manageable.includes(id)
          : granted.includes(id) || (hasGlobalAccess && pub.includes(id)),
      ),
  };
}

const globalReader = {
  type: "user" as const,
  id: "g",
  accessRules: ["catalog.system.read"],
};
const teamUser = { type: "user" as const, id: "t", accessRules: [] };
const service = { type: "service" as const };

const edges = [
  { id: "e1", sourceSystemId: "A", targetSystemId: "B" },
  { id: "e2", sourceSystemId: "A", targetSystemId: "PRIV" },
  { id: "e3", sourceSystemId: "PRIV", targetSystemId: "B" },
];

describe("edgeBelongsToSystem (update/delete IDOR guard)", () => {
  it("accepts the edge's own source system", () => {
    expect(
      edgeBelongsToSystem({ edge: { sourceSystemId: "A" }, systemId: "A" }),
    ).toBe(true);
  });
  it("rejects a foreign system id paired with the edge id", () => {
    expect(
      edgeBelongsToSystem({ edge: { sourceSystemId: "A" }, systemId: "X" }),
    ).toBe(false);
  });
});

describe("edge list visibility", () => {
  it("global reader sees edges between readable systems but not team-private ones", async () => {
    const auth = makeAuth({ pub: ["A", "B"] });
    const readable = await readableEndpointIds({
      user: globalReader,
      auth,
      edges,
    });
    expect(
      filterEdgesToReadable({ edges, readable }).map((e) => e.id),
    ).toEqual(["e1"]);
  });

  it("team grant holder sees edges touching granted systems", async () => {
    const auth = makeAuth({ granted: ["A", "PRIV"], pub: ["B"] });
    const readable = await readableEndpointIds({ user: teamUser, auth, edges });
    expect(
      filterEdgesToReadable({ edges, readable }).map((e) => e.id),
    ).toEqual(["e2"]);
  });

  it("caller with neither sees nothing", async () => {
    const readable = await readableEndpointIds({
      user: teamUser,
      auth: makeAuth({ pub: ["A", "B", "PRIV"] }),
      edges,
    });
    expect(filterEdgesToReadable({ edges, readable })).toEqual([]);
  });

  it("anonymous with the rule sees edges between public systems only", async () => {
    const readable = await readableEndpointIds({
      user: undefined,
      auth: makeAuth({
        anonymousRules: ["catalog.system.read"],
        priv: ["PRIV"],
      }),
      edges,
    });
    expect(
      filterEdgesToReadable({ edges, readable }).map((e) => e.id),
    ).not.toContain("e2");
    expect(readable.has("PRIV")).toBe(false);
    expect(readable.has("A")).toBe(true);
  });

  it("service sees every edge", async () => {
    const readable = await readableEndpointIds({
      user: service,
      auth: makeAuth(),
      edges,
    });
    expect(filterEdgesToReadable({ edges, readable })).toHaveLength(3);
  });

  it("per-system list: the anchor is trusted, only the other endpoint is checked", () => {
    expect(
      filterEdgesToReadable({
        edges,
        readable: new Set(["B"]),
        anchorSystemId: "A",
      }).map((e) => e.id),
    ).toEqual(["e1"]);
  });
});

describe("canReadTargetSystem (create)", () => {
  it("global reader may target a non-private system", async () => {
    expect(
      await canReadTargetSystem({
        user: globalReader,
        auth: makeAuth({ pub: ["B"] }),
        targetSystemId: "B",
      }),
    ).toBe(true);
  });
  it("team grant holder may target a granted system", async () => {
    expect(
      await canReadTargetSystem({
        user: teamUser,
        auth: makeAuth({ granted: ["PRIV"] }),
        targetSystemId: "PRIV",
      }),
    ).toBe(true);
  });
  it("caller without read access is refused", async () => {
    expect(
      await canReadTargetSystem({
        user: teamUser,
        auth: makeAuth({ pub: ["B"] }),
        targetSystemId: "B",
      }),
    ).toBe(false);
    expect(
      await canReadTargetSystem({
        user: globalReader,
        auth: makeAuth({ pub: ["B"] }),
        targetSystemId: "PRIV",
      }),
    ).toBe(false);
  });
  it("service may target anything", async () => {
    expect(
      await canReadTargetSystem({
        user: service,
        auth: makeAuth(),
        targetSystemId: "PRIV",
      }),
    ).toBe(true);
  });
});

describe("authorizeTargetSystem (create gates the target on MANAGE)", () => {
  it("is ok when the caller manages the target", async () => {
    expect(
      await authorizeTargetSystem({
        user: teamUser,
        auth: makeAuth({ granted: ["B"], manageable: ["B"] }),
        targetSystemId: "B",
      }),
    ).toBe("ok");
  });
  it("is forbidden when the target is readable but not manageable", async () => {
    expect(
      await authorizeTargetSystem({
        user: teamUser,
        auth: makeAuth({ granted: ["B"] }),
        targetSystemId: "B",
      }),
    ).toBe("forbidden");
  });
  it("is not-found when the target is not readable (no oracle)", async () => {
    expect(
      await authorizeTargetSystem({
        user: teamUser,
        auth: makeAuth({ manageable: ["B"] }),
        targetSystemId: "B",
      }),
    ).toBe("not-found");
  });
  it("lets a service through", async () => {
    expect(
      await authorizeTargetSystem({
        user: service,
        auth: makeAuth(),
        targetSystemId: "B",
      }),
    ).toBe("ok");
  });
});
