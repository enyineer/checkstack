import { describe, expect, it } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import { defineResource } from "@checkstack/common";
import {
  createInheritanceWorld,
  PRIVATE_MARKER,
  teamRole,
} from "@checkstack/test-utils-backend";
import { catalogAccess, filterCatalogIdsForCaller } from "@checkstack/catalog-common";
import { createWallGate } from "./wall-gate";

const maintenance = defineResource({
  plugin: { pluginId: "maintenance" },
  id: "maintenance",
  label: "Maintenance",
  labelPlural: "Maintenances",
  levels: {
    read: { description: "Read maintenances" },
    manage: { description: "Manage maintenances" },
  },
});
const rule = maintenance.rules.read;

const creator = (accessRules: string[]): AuthUser => ({
  type: "user",
  id: "creator",
  name: "Creator",
  accessRules,
  roles: [],
  teamIds: [],
});

function world() {
  const fake = createInheritanceWorld({
    childType: maintenance.type,
    kind: "operational",
  });
  fake.setTeams({ userId: "creator", teamIds: [] });
  fake.setChildTuples({
    childId: "private",
    tuples: [PRIVATE_MARKER, teamRole({ teamId: "red", role: "viewer" })],
  });
  return { fake, gate: createWallGate({ auth: fake.auth }) };
}

describe("wall gate: what a link may show of the ids a panel names", () => {
  const ids = ["open", "private"];

  it("drops a team-private object although the creator holds the global rule", async () => {
    const { gate } = world();
    expect(
      await gate({ principal: creator([rule.qualifiedId]), accessRule: rule, ids }),
    ).toEqual(["open"]);
  });

  it("drops a team-private system although the creator holds the global rule", async () => {
    const { fake } = world();
    fake.setSystemTuples({
      systemId: "private",
      tuples: [PRIVATE_MARKER, teamRole({ teamId: "red", role: "viewer" })],
    });
    const readable = await filterCatalogIdsForCaller({
      user: creator([catalogAccess.system.read.qualifiedId]),
      auth: fake.auth,
      kind: "system",
      ids,
    });
    expect([...readable]).toEqual(["open"]);
  });

  it("keeps a private object for a creator on the owning team", async () => {
    const { fake, gate } = world();
    fake.setTeams({ userId: "creator", teamIds: ["red"] });
    expect(
      await gate({ principal: creator([]), accessRule: rule, resourceType: maintenance.type, ids }),
    ).toEqual(["private"]);
  });

  it("shows nothing to a creator with neither the rule nor a role", async () => {
    const { gate } = world();
    expect(await gate({ principal: creator([]), accessRule: rule, ids })).toEqual([]);
  });

  it("throws when the lookup fails, so no panel reads as empty", async () => {
    const { fake } = world();
    const gate = createWallGate({
      auth: {
        ...fake.auth,
        listAccessibleObjectIds: async () => {
          throw new Error("auth unreachable");
        },
      },
    });
    await expect(
      gate({ principal: creator([rule.qualifiedId]), accessRule: rule, ids }),
    ).rejects.toThrow("auth unreachable");
  });
});
