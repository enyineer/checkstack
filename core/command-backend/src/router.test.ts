import { describe, expect, it } from "bun:test";
import {
  anonymousPrincipal,
  applicationPrincipal,
  callRouter,
  createCallContext,
  createMockLogger,
  teamPrincipal,
  userPrincipal,
} from "@checkstack/test-utils-backend";
import { defineResource, proc, type TeamRole } from "@checkstack/common";
import { z } from "zod";
import { createCommandRegistry } from "./registry";
import { createCommandRouter } from "./router";

/**
 * The palette offers a command to exactly the callers its procedure accepts: a
 * global-rule holder, a team role strong enough for the rule's level, a creator.
 * It used to count only manage-level grants, and only when the author repeated
 * the resource type by hand, so a team Responder never saw "Create incident".
 */
const incident = defineResource({
  plugin: { pluginId: "incident" },
  id: "incident",
  label: "Incident",
  labelPlural: "Incidents",
  levels: {
    read: { description: "r" },
    operate: { description: "o" },
    manage: { description: "m" },
  },
});
const system = defineResource({
  plugin: { pluginId: "catalog" },
  id: "system",
  label: "System",
  labelPlural: "Systems",
  levels: { read: { description: "r" }, manage: { description: "m" } },
});

const base = {
  userType: "authenticated" as const,
  ai: { exclude: "Test fixture." },
  docs: { summary: "Fixture" },
};
const contract = {
  list: proc({
    ...base,
    operationType: "query",
    access: [incident.rules.read],
    instanceAccess: { by: "listFilter" },
  }).output(z.array(z.string())),
  create: proc({
    ...base,
    operationType: "mutation",
    access: [incident.rules.operate],
    instanceAccess: {
      by: "create",
      teamIdParam: "teamId",
      idField: "id",
      parent: { type: system.type, idParam: "systemId" },
    },
  }).output(z.object({ id: z.string() })),
  update: proc({
    ...base,
    operationType: "mutation",
    access: [incident.rules.manage],
    instanceAccess: { by: "id", idParam: "id" },
  }).output(z.void()),
};

function setup() {
  const registry = createCommandRegistry();
  registry.register({
    plugin: { pluginId: "incident", title: "Incidents" },
    contribution: {
      commands: [
        { id: "list", label: "Incidents", route: "/i", gate: { procedure: contract.list } },
        { id: "create", label: "Create incident", route: "/i/new", gate: { procedure: contract.create } },
        { id: "manage", label: "Manage incidents", route: "/i", gate: { procedure: contract.update } },
        { id: "mine", label: "My incident settings", route: "/me" },
      ],
      providers: [
        {
          id: "incidents",
          label: "Incidents",
          search: async ({ context }) => {
            const visible = await context.filterAccessibleIds({
              pluginMetadata: { pluginId: "incident" },
              rule: incident.rules.read,
              ids: ["i1", "i2"],
            });
            return ["i1", "i2"]
              .filter((id) => visible.has(id))
              .map((id) => ({
                id,
                type: "entity" as const,
                title: `Outage ${id}`,
                category: "Incidents",
                route: `/i/${id}`,
              }));
          },
        },
      ],
    },
  });
  return createCommandRouter({
    logger: createMockLogger(),
    registry,
    isTeamManager: async () => false,
  });
}

async function commandsOf(as: Parameters<typeof callRouter>[0]["as"]): Promise<string[]> {
  const commands = await callRouter({ procedure: setup().getCommands, input: undefined, as });
  return commands.map((command) => command.id.replace("incident.", "")).toSorted();
}

const roleOn = (objectType: string, objectId: string, role: TeamRole) =>
  teamPrincipal({ grants: [{ objectType, objectId, role }] });

describe("command palette: who sees which command", () => {
  it("a global-rule holder sees what the rule's level opens", async () => {
    expect(await commandsOf(userPrincipal({ rules: [incident.rules.manage.qualifiedId] }))).toEqual([
      "create", "list", "manage", "mine",
    ]);
    expect(await commandsOf(userPrincipal({ rules: [incident.rules.read.qualifiedId] }))).toEqual([
      "list", "mine",
    ]);
  });

  it("each team role on an incident sees the commands its level opens", async () => {
    expect(await commandsOf(roleOn(incident.type, "i1", "viewer"))).toEqual(["list", "mine"]);
    expect(await commandsOf(roleOn(incident.type, "i1", "responder"))).toEqual(["list", "mine"]);
    expect(await commandsOf(roleOn(incident.type, "i1", "editor"))).toEqual(["list", "manage", "mine"]);
    expect(await commandsOf(roleOn(incident.type, "i1", "owner"))).toEqual(["list", "manage", "mine"]);
  });

  it("a team Responder on a system may create an incident for it, a Viewer may not", async () => {
    expect(await commandsOf(roleOn(system.type, "s1", "responder"))).toContain("create");
    expect(await commandsOf(roleOn(system.type, "s1", "viewer"))).not.toContain("create");
  });

  it("a creator sees create", async () => {
    expect(await commandsOf(teamPrincipal({ creates: [incident.type] }))).toContain("create");
  });

  it("a user with neither sees only commands without a gate, a guest none", async () => {
    expect(await commandsOf(userPrincipal({ rules: [] }))).toEqual(["mine"]);
    expect(await commandsOf(anonymousPrincipal({ rules: [incident.rules.read.qualifiedId] }))).toEqual([]);
  });

  it("an application key is filtered by its rules like a user", async () => {
    expect(
      await commandsOf(applicationPrincipal({ rules: [incident.rules.read.qualifiedId] })),
    ).toEqual(["list", "mine"]);
  });

  it("hides team-gated commands when the auth service does not answer", async () => {
    const as = roleOn(incident.type, "i1", "editor");
    const router = setup();
      const context = createCallContext({ principal: as });
    const down = () => Promise.reject(new Error("auth is down"));
    const commands = await callRouter({
      procedure: router.getCommands,
      input: undefined,
      as,
      auth: { ...context.auth, hasAnyTypeGrant: down, hasCreateCapability: down },
    });
    expect(commands.map((command) => command.id)).toEqual(["incident.mine"]);
  });

  it("asks the auth service only what the rules leave open, and nothing for a caller in no team", async () => {
    const asked = async (as: Parameters<typeof callRouter>[0]["as"] & {}) => {
      const context = createCallContext({ principal: as });
      let count = 0;
      await callRouter({
        procedure: setup().getCommands,
        input: undefined,
        as,
        auth: {
          ...context.auth,
          hasAnyTypeGrant: (params) => {
            count += 1;
            return context.auth.hasAnyTypeGrant(params);
          },
          hasCreateCapability: (params) => {
            count += 1;
            return context.auth.hasCreateCapability(params);
          },
        },
      });
      return count;
    };
    expect(await asked(userPrincipal({ rules: ["*"] }))).toBe(0);
    expect(await asked(userPrincipal({ rules: [] }))).toBe(0);
    expect(await asked(roleOn(incident.type, "i1", "viewer"))).toBeGreaterThan(0);
  });

  it("an entity a team may read is found, without a gate on the result", async () => {
    const results = await callRouter({
      procedure: setup().search,
      input: { query: "outage" },
      as: roleOn(incident.type, "i1", "viewer"),
    });
    expect(results.map((result) => result.id)).toEqual(["incident.i1"]);
  });
});
