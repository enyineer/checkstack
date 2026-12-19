import { describe, expect, it } from "bun:test";
import {
  createInheritanceWorld,
  PRIVATE_MARKER,
  teamRole,
} from "@checkstack/test-utils-backend";
import { healthCheckResourceTypes } from "@checkstack/healthcheck-common";
import { keepReadableConfigurations } from "./system-read-filter";

/**
 * `getSystemConfigurations` (parent on `catalog.system`) narrows the checks of
 * a system to the ones the caller may read: a team-private check stays hidden
 * from a global configuration reader. World: S1 has a team-1 Viewer; `c-pub`
 * and `c-priv` are on S1; `c-priv` is private to team-2.
 */

const READ_RULES = ["healthcheck.healthcheck.read", "catalog.system.read"];

function scenario() {
  const world = createInheritanceWorld({
    childType: healthCheckResourceTypes.configuration,
    kind: "operational",
  });
  world.setTeams({ userId: "member", teamIds: ["team-1"] });
  world.setTeams({ userId: "owner", teamIds: ["team-2"] });
  world.setTeams({ userId: "gina", teamIds: [] });
  world.setTeams({ userId: "nobody", teamIds: [] });
  world.setSystemTuples({
    systemId: "S1",
    tuples: [teamRole({ teamId: "team-1", role: "viewer" })],
  });
  world.setLinks({ childId: "c-pub", systemIds: ["S1"] });
  world.setLinks({ childId: "c-priv", systemIds: ["S1"] });
  world.setChildTuples({
    childId: "c-priv",
    tuples: [PRIVATE_MARKER, teamRole({ teamId: "team-2", role: "viewer" })],
  });
  return world;
}

const configurations = [{ id: "c-pub" }, { id: "c-priv" }];

async function visible(
  user: Parameters<typeof keepReadableConfigurations>[0]["user"],
): Promise<string[]> {
  const world = scenario();
  const out = await keepReadableConfigurations({
    user,
    auth: world.auth,
    configurations,
  });
  return out.map((c) => c.id).toSorted();
}

describe("per-system health check configuration read", () => {
  it("hides a private check from a global configuration reader", async () => {
    expect(
      await visible({ type: "user", id: "gina", accessRules: READ_RULES }),
    ).toEqual(["c-pub"]);
  });

  it("shows the private check to its owning team", async () => {
    expect(
      await visible({ type: "user", id: "owner", accessRules: READ_RULES }),
    ).toEqual(["c-priv", "c-pub"]);
  });

  it("lets a team member of the system read via the inherited grant", async () => {
    expect(await visible({ type: "user", id: "member" })).toEqual([
      "c-priv",
      "c-pub",
    ]);
  });

  it("trusts a service caller", async () => {
    expect(await visible({ type: "service" })).toEqual(["c-priv", "c-pub"]);
  });

  it("shows nothing to a caller with neither a rule nor a grant", async () => {
    expect(await visible({ type: "user", id: "nobody" })).toEqual([]);
  });
});
