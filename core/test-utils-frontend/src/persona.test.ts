import { describe, expect, it } from "bun:test";
import {
  defineResource,
  proc,
  type PluginMetadata,
  type ProcedureWithMeta, testPluginMetadata } from "@checkstack/common";
import { z } from "zod";
import {
  adminPersona,
  createPersonaAccessApi,
  guestPersona,
  teamPersona,
  userPersona,
} from "./persona";

const pluginMetadata: PluginMetadata = testPluginMetadata({ pluginId: "widgets" });
const widget = defineResource({
  plugin: pluginMetadata,
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: {
    read: { description: "View widgets" },
    manage: { description: "Edit widgets" },
  },
});

const contract = {
  create: proc({
    ai: { title: "Test tool", effect: "mutate", description: "Create a widget." },
    userType: "authenticated",
    access: [widget.rules.manage],
    instanceAccess: { by: "create" },
  }).output(z.object({ id: z.string() })),
  update: proc({
    ai: { title: "Test tool", effect: "mutate", description: "Update a widget." },
    userType: "authenticated",
    access: [widget.rules.manage],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(z.object({ id: z.string() }))
    .output(z.object({ id: z.string() })),
  helper: proc({
    ai: { title: "Test tool", effect: "read", description: "An editor helper." },
    userType: "authenticated",
    access: [widget.rules.manage],
    instanceAccess: { by: "type" },
  }).output(z.object({ ok: z.boolean() })),
  settings: proc({
    ai: { title: "Test tool", effect: "read", description: "Read the settings." },
    userType: "authenticated",
    access: [widget.rules.read],
    instanceAccess: { by: "global" },
  }).output(z.object({ ok: z.boolean() })),
  self: proc({
    ai: { title: "Test tool", effect: "read", description: "A personal read." },
    userType: "authenticated",
    access: [],
  }).output(z.object({ ok: z.boolean() })),
};

const asProcedure = (value: unknown) => value as ProcedureWithMeta;

describe("createPersonaAccessApi", () => {
  it("an admin passes every procedure gate", () => {
    const api = createPersonaAccessApi({ persona: adminPersona() });
    for (const procedure of Object.values(contract)) {
      expect(api.useProcedureAccess(asProcedure(procedure)).allowed).toBe(true);
    }
  });

  it("a global-only procedure admits only the rule holder, even a team member", () => {
    const team = createPersonaAccessApi({
      persona: teamPersona({ manageableTypes: [widget.type] }),
    });
    expect(team.useProcedureAccess(asProcedure(contract.settings)).allowed).toBe(false);
    const holder = createPersonaAccessApi({
      persona: userPersona({ rules: [widget.rules.read.qualifiedId] }),
    });
    expect(holder.useProcedureAccess(asProcedure(contract.settings)).allowed).toBe(true);
  });

  it("a create gate follows the team creator grant", () => {
    const withGrant = createPersonaAccessApi({
      persona: teamPersona({ canCreate: true }),
    });
    const without = createPersonaAccessApi({ persona: teamPersona() });
    expect(withGrant.useProcedureAccess(asProcedure(contract.create)).allowed).toBe(true);
    expect(without.useProcedureAccess(asProcedure(contract.create)).allowed).toBe(false);
  });

  it("an id gate follows the objects a team grant covers", () => {
    const api = createPersonaAccessApi({
      persona: teamPersona({ accessibleIds: { [widget.type]: ["w1"] } }),
    });
    expect(api.useProcedureAccess(asProcedure(contract.update), { id: "w1" }).allowed).toBe(true);
    expect(api.useProcedureAccess(asProcedure(contract.update), { id: "w2" }).allowed).toBe(false);
  });

  it("a type-scoped helper admits a team that manages the type", () => {
    const api = createPersonaAccessApi({
      persona: teamPersona({ manageableTypes: [widget.type] }),
    });
    expect(api.useProcedureAccess(asProcedure(contract.helper)).allowed).toBe(true);
    expect(api.useSurfaceAccess(asProcedure(contract.helper)).allowed).toBe(true);
    expect(
      createPersonaAccessApi({ persona: userPersona() }).useSurfaceAccess(
        asProcedure(contract.helper),
      ).allowed,
    ).toBe(false);
  });

  it("a procedure without a rule is open to a signed-in caller, not a guest", () => {
    expect(
      createPersonaAccessApi({ persona: userPersona() }).useProcedureAccess(
        asProcedure(contract.self),
      ).allowed,
    ).toBe(true);
    expect(
      createPersonaAccessApi({ persona: guestPersona() }).useProcedureAccess(
        asProcedure(contract.self),
      ).allowed,
    ).toBe(false);
  });

  it("reports the persona's session facts", () => {
    expect(
      createPersonaAccessApi({ persona: guestPersona() }).useIsAuthenticated()
        .isAuthenticated,
    ).toBe(false);
    const principal = createPersonaAccessApi({
      persona: teamPersona({ manager: true }),
    }).useGatePrincipal().principal;
    expect(principal.managesAnyTeam).toBe(true);
    expect(principal.isInAnyTeam).toBe(true);
  });
});
