import { describe, expect, it } from "bun:test";
import { filterSloRowsForCaller } from "./read-access";

/**
 * Fake auth: `granted[type]` = ids readable via team grant, `pub[type]` = ids
 * readable via the global rule (not team-private).
 */
function makeAuth({
  granted = {} as Record<string, string[]>,
  pub = {} as Record<string, string[]>,
  anonymousRules = [] as string[],
  /** Team-private ids per type (hidden from anonymous callers). */
  priv = {} as Record<string, string[]>,
} = {}) {
  return {
    getAnonymousAccessRules: async () => anonymousRules,
    filterPublicObjectIds: async ({
      objectType,
      objectIds,
    }: {
      objectType: string;
      objectIds: string[];
    }) => objectIds.filter((id) => !(priv[objectType] ?? []).includes(id)),
    listAccessibleObjectIds: async ({
      objectType,
      objectIds,
      hasGlobalAccess,
    }: {
      objectType: string;
      objectIds: string[];
      hasGlobalAccess: boolean;
    }) =>
      objectIds.filter(
        (id) =>
          (granted[objectType] ?? []).includes(id) ||
          (hasGlobalAccess && (pub[objectType] ?? []).includes(id)),
      ),
  };
}

const rows = [
  { objectiveId: "o-pub", systemId: "s-pub" },
  { objectiveId: "o-priv", systemId: "s-pub" },
  { objectiveId: "o-pub2", systemId: "s-priv" },
];
const run = (
  user: Parameters<typeof filterSloRowsForCaller>[0]["user"],
  auth: ReturnType<typeof makeAuth>,
  withObjective = true,
) =>
  filterSloRowsForCaller({
    user,
    auth,
    rows,
    getSystemId: (r) => r.systemId,
    getObjectiveId: withObjective ? (r) => r.objectiveId : undefined,
  }).then((r) => r.map((x) => x.objectiveId));

const globalReader = {
  type: "user" as const,
  id: "g",
  accessRules: ["catalog.system.read", "slo.slo.read"],
};
const teamUser = { type: "user" as const, id: "t", accessRules: [] };
const pub = {
  "catalog.system": ["s-pub"],
  "slo.slo": ["o-pub", "o-pub2"],
};

describe("filterSloRowsForCaller", () => {
  it("global reader: public rows only, team-private SLOs and systems hidden", async () => {
    expect(await run(globalReader, makeAuth({ pub }))).toEqual(["o-pub"]);
  });

  it("team grant holder: rows on granted SLOs/systems are visible", async () => {
    const auth = makeAuth({
      pub,
      granted: { "catalog.system": ["s-pub", "s-priv"], "slo.slo": ["o-priv", "o-pub2"] },
    });
    expect(await run(teamUser, auth)).toEqual(["o-priv", "o-pub2"]);
  });

  it("neither rule nor grant: nothing", async () => {
    expect(await run(teamUser, makeAuth({ pub }))).toEqual([]);
  });

  it("service: everything", async () => {
    expect(await run({ type: "service" }, makeAuth())).toHaveLength(3);
  });

  it("anonymous: follows the anonymous role (public data stays visible)", async () => {
    expect(
      await run(
        undefined,
        makeAuth({ anonymousRules: ["catalog.system.read", "slo.slo.read"] }),
      ),
    ).toHaveLength(3);
    expect(await run(undefined, makeAuth())).toEqual([]);
  });

  it("anonymous: team-private objectives and systems stay hidden", async () => {
    expect(
      await run(
        undefined,
        makeAuth({
          anonymousRules: ["catalog.system.read", "slo.slo.read"],
          priv: { "catalog.system": ["s-priv"], "slo.slo": ["o-priv"] },
        }),
      ),
    ).toEqual(["o-pub"]);
  });

  it("system-only rows (milestones) check just the system", async () => {
    expect(await run(globalReader, makeAuth({ pub }), false)).toEqual([
      "o-pub",
      "o-priv",
    ]);
  });

  it("throws when the auth service errors, never an empty answer", async () => {
    const auth = {
      ...makeAuth(),
      listAccessibleObjectIds: async () => {
        throw new Error("auth down");
      },
    };
    await expect(run(globalReader, auth)).rejects.toThrow("auth down");
  });
});
