import { describe, expect, it } from "bun:test";

import { assignSystemOwners, type SystemOwnersPort } from "./system-owners";

const SYNCED = "team-synced";
const MAPPED = "team-mapped";
const FALLBACK = "team-fallback";

/** One imported system `sys` of a component owned by `owner`. */
async function assign({
  owner,
  assigned = [],
  owners = new Map(),
  createTeamPerGroup = true,
  groupTeamMap,
  fallbackTeamId = FALLBACK,
  defaultOwnerGroup,
  teams = [SYNCED, MAPPED, FALLBACK],
}: {
  owner?: string;
  assigned?: string[];
  owners?: Map<string, string>;
  createTeamPerGroup?: boolean;
  groupTeamMap?: Record<string, string>;
  fallbackTeamId?: string;
  defaultOwnerGroup?: string;
  teams?: string[];
}) {
  const written: string[] = [];
  const recorded: string[] = [];
  const port: SystemOwnersPort = {
    loadSettings: async () => ({
      options: { createTeamPerGroup, fallbackTeamId, groupTeamMap },
      defaultOwnerGroup,
    }),
    listManagedTeams: async () => [{ groupRef: "group:default/payments", teamId: SYNCED }],
    listTeamIds: async () => teams,
    listAssigned: async () => assigned,
    listOwners: async () => owners,
    setOwner: async ({ teamId }) => void written.push(teamId),
    recordAssigned: async ({ teamId }) => void recorded.push(teamId),
  };
  await assignSystemOwners({
    port,
    imported: [{ entityRef: "component:default/api", systemId: "sys", location: "import:backstage" }],
    catalog: {
      owners: new Map([["component:default/api", { owner, namespace: "default" }]]),
      groupRefs: new Set(["group:default/payments", "group:default/new"]),
    },
  });
  expect(recorded).toEqual(owners.has("sys") ? [owners.get("sys")!] : written);
  return written;
}

describe("the owning team of an imported system", () => {
  it("is the team of the Backstage owner, however the owner is written", async () => {
    for (const owner of ["payments", "Payments", "group:default/payments", "group:Payments"]) {
      expect(await assign({ owner })).toEqual([SYNCED]);
    }
  });

  it("is the team the admin chose for the group, before any other", async () => {
    expect(await assign({ owner: "payments", groupTeamMap: { "default/Payments": MAPPED } })).toEqual([MAPPED]);
  });

  it("is the team of the default group when the component names no owner", async () => {
    expect(await assign({ defaultOwnerGroup: "payments" })).toEqual([SYNCED]);
  });

  it("is the fallback team for an owner without a team", async () => {
    expect(await assign({})).toEqual([FALLBACK]);
    expect(await assign({ owner: "user:default/jane" })).toEqual([FALLBACK]);
    expect(await assign({ owner: "payments", createTeamPerGroup: false })).toEqual([FALLBACK]);
  });

  it("waits for the team the team sync will make for the group", async () => {
    expect(await assign({ owner: "new" })).toEqual([]);
  });

  it("is never a deleted team", async () => {
    expect(await assign({ owner: "user:default/jane", teams: [] })).toEqual([]);
  });

  it("is given once, and never to a system a team already owns", async () => {
    expect(await assign({ owner: "payments", assigned: ["sys"] })).toEqual([]);
    expect(await assign({ owner: "payments", owners: new Map([["sys", "team-hand"]]) })).toEqual([]);
  });
});
