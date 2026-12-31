import { describe, expect, it } from "bun:test";
import { defineResource, foreignResourceType } from "./access-utils";
import type { InstanceAccess } from "./access-utils";
import type { ProcedureMetadataBase } from "./types";
import {
  resolveCallGate,
  resolveProcedureGate,
  type ProcedureGate,
  type ProcedureWithMeta,
} from "./procedure-gate";

/** A rule gate, failing the test if the procedure resolved to the rule-less one. */
function ruleGate(args: Parameters<typeof resolveProcedureGate>[0]): ProcedureGate {
  const gate = resolveProcedureGate(args);
  if (gate.kind === "noRule") throw new Error("expected a procedure with an access rule");
  return gate;
}

function ruleCallGate(args: Parameters<typeof resolveCallGate>[0]): ProcedureGate {
  const gate = resolveCallGate(args);
  if (gate.kind === "noRule") throw new Error("expected a procedure with an access rule");
  return gate;
}

const PLUGIN_ID = "automation";

// The `manage` rule for resource "automation" — its qualified type is
// `automation.automation` (the value the backend keys team grants on).
const automationAccess = defineResource({ plugin: { pluginId: PLUGIN_ID }, id: "automation", label: "Automation", labelPlural: "Automations", levels: { read: { description: "read" }, manage: { description: "manage" } } }).rules;

/**
 * Build a minimal contract-procedure stand-in carrying the given metadata under
 * oRPC's `~orpc.meta`, exactly the shape `resolveProcedureGate` reads.
 */
function procedure(meta: ProcedureMetadataBase): ProcedureWithMeta {
  return { "~orpc": { meta } };
}

function meta(
  access: ProcedureMetadataBase["access"],
  instanceAccess?: InstanceAccess,
): ProcedureMetadataBase {
  return {
    userType: "authenticated",
    operationType: "mutation",
    access,
    instanceAccess,
  };
}

describe("resolveProcedureGate", () => {
  it("classifies a missing instanceAccess as a global-rule gate", () => {
    const gate = ruleGate({
      procedure: procedure(meta([automationAccess.manage])),
    });
    expect(gate.kind).toBe("global");
    expect(gate.objectType).toBe("automation.automation");
    expect(gate.accessRule).toBe(automationAccess.manage);
    expect(gate.action).toBe("manage");
  });

  it("classifies explicit global:true as a global-rule gate", () => {
    const gate = ruleGate({
      procedure: procedure(meta([automationAccess.manage], { by: "global" })),
    });
    expect(gate.kind).toBe("global");
  });

  it("classifies listFilter / record / bulk as open (server-scoped)", () => {
    for (const ia of [
      { by: "listFilter" },
      { by: "record", key: "byId" },
      { by: "bulk", idsParam: "ids" },
    ] satisfies InstanceAccess[]) {
      const gate = ruleGate({
        procedure: procedure(meta([automationAccess.read], ia)),
      });
      expect(gate.kind).toBe("open");
    }
  });

  it("gates a CALL of a listFilter list like the backend: global rule or a readable object", () => {
    // The surface stays open; the call throws without a readable object (G11).
    const list = procedure(meta([automationAccess.read], { by: "listFilter" }));
    const gate = ruleCallGate({ procedure: list });
    expect(gate.kind).toBe("recordScoped");
    expect(gate.objectType).toBe("automation.automation");
    expect(gate.action).toBe("read");
    // record / bulk calls are post-filtered and stay open.
    for (const ia of [
      { by: "record", key: "byId" },
      { by: "bulk", idsParam: "ids" },
    ] satisfies InstanceAccess[]) {
      expect(ruleCallGate({ procedure: procedure(meta([automationAccess.read], ia)) }).kind).toBe(
        "open",
      );
    }
  });

  it("classifies idParam and resolves the resource id from the input", () => {
    const gate = ruleGate({
      procedure: procedure(meta([automationAccess.manage], { by: "id", idParam: "id" })),
      input: { id: "auto-1" },
    });
    expect(gate.kind).toBe("idParam");
    expect(gate.resourceId).toBe("auto-1");
    expect(gate.action).toBe("manage");
  });

  it("resolves a nested dot-notation idParam path", () => {
    const gate = ruleGate({
      procedure: procedure(
        meta([automationAccess.read], { by: "id", idParam: "params.systemId" }),
      ),
      input: { params: { systemId: "sys-9" } },
    });
    expect(gate.resourceId).toBe("sys-9");
  });

  it("leaves resourceId undefined when the input omits the id", () => {
    const gate = ruleGate({
      procedure: procedure(meta([automationAccess.manage], { by: "id", idParam: "id" })),
      input: {},
    });
    expect(gate.kind).toBe("idParam");
    expect(gate.resourceId).toBeUndefined();
  });

  it("uses the rule's own level for idParam action (read stays read)", () => {
    const gate = ruleGate({
      procedure: procedure(meta([automationAccess.read], { by: "id", idParam: "id" })),
      input: { id: "auto-1" },
    });
    expect(gate.action).toBe("read");
  });

  it("classifies create and surfaces the parent type when present", () => {
    const plain = ruleGate({
      procedure: procedure(
        meta([automationAccess.manage], { by: "create", teamIdParam: "teamId", idField: "id" }),
      ),
    });
    expect(plain.kind).toBe("create");
    expect(plain.parentType).toBeUndefined();
    expect(plain.action).toBe("manage");

    const parented = ruleGate({
      procedure: procedure(
        meta([automationAccess.manage], { by: "create", parent: { type: foreignResourceType({ qualified: "catalog.system" }), idParam: "systemId" } }),
      ),
    });
    expect(parented.kind).toBe("create");
    expect(parented.parentType).toBe("catalog.system");
    // Carries the synthetic parent-MANAGE rule so a global parent-manager is
    // offered the create affordance (the latent create.parent gap).
    expect(parented.parentAccessRule?.pluginId).toBe("catalog");
    expect(parented.parentAccessRule?.resource).toBe("system");
    expect(parented.parentAccessRule?.level).toBe("manage");
    expect(parented.parentAccessRule?.id).toBe("system.manage");
  });

  it("leaves parentAccessRule undefined for a create without a parent gate", () => {
    const gate = ruleGate({
      procedure: procedure(
        meta([automationAccess.manage], { by: "create", teamIdParam: "teamId", idField: "id" }),
      ),
    });
    expect(gate.parentAccessRule).toBeUndefined();
    expect(gate.alsoAcceptCreatorOf).toBeUndefined();
  });

  it("surfaces create.alsoAcceptCreatorOf sibling types on the gate", () => {
    const gate = ruleGate({
      procedure: procedure(
        meta([automationAccess.manage], {
          by: "create",
          teamIdParam: "teamId",
          idField: "id",
          alsoAcceptCreatorOf: [foreignResourceType({ qualified: "catalog.system" })],
        }),
      ),
    });
    expect(gate.kind).toBe("create");
    expect(gate.alsoAcceptCreatorOf).toEqual(["catalog.system"]);
  });

  it("classifies typeScoped and defaults its action to the rule level", () => {
    const gate = ruleGate({
      procedure: procedure(meta([automationAccess.read], { by: "type" })),
    });
    expect(gate.kind).toBe("typeScoped");
    expect(gate.action).toBe("read");

    const explicit = ruleGate({
      procedure: procedure(
        meta([automationAccess.read], { by: "type", action: "manage" }),
      ),
    });
    expect(explicit.action).toBe("manage");
  });

  it("parent+id: own rule is the accessRule, parent access is carried separately", () => {
    const gate = ruleGate({
      procedure: procedure(
        meta([automationAccess.manage], { by: "parent", type: foreignResourceType({ qualified: "catalog.system" }), action: "manage", idParam: "systemId" }),
      ),
      input: { systemId: "sys-1" },
    });
    expect(gate.kind).toBe("parentScope");
    // The procedure's OWN rule is still required.
    expect(gate.accessRule.id).toBe(automationAccess.manage.id);
    // Team grants key on the PARENT type, at the action the own rule maps to.
    expect(gate.objectType).toBe("catalog.system");
    expect(gate.action).toBe("manage");
    // Parent access: reconstructs exactly the parent grant the backend checks.
    expect(gate.parent?.resourceId).toBe("sys-1");
    expect(gate.parent?.action).toBe("manage");
    expect(gate.parent?.accessRule.pluginId).toBe("catalog");
    expect(gate.parent?.accessRule.resource).toBe("system");
    expect(gate.parent?.accessRule.level).toBe("manage");
    expect(gate.parent?.accessRule.id).toBe("system.manage");
  });

  it("defaults the parent action to read and derives the own-rule team action from its level", () => {
    const readGate = ruleGate({
      procedure: procedure(
        meta([automationAccess.read], { by: "parent", type: foreignResourceType({ qualified: "catalog.system" }), idParam: "systemId" }),
      ),
      input: { systemId: "sys-1" },
    });
    expect(readGate.kind).toBe("parentScope");
    expect(readGate.parent?.action).toBe("read");
    expect(readGate.parent?.accessRule.id).toBe("system.read");
    expect(readGate.action).toBe("read");

    // A manage-level rule over a READ-gated parent: the team must still MANAGE
    // the parent to satisfy the own rule, but only read it to reach it.
    const manageGate = ruleGate({
      procedure: procedure(
        meta([automationAccess.manage], { by: "parent", type: foreignResourceType({ qualified: "catalog.system" }), idParam: "systemId" }),
      ),
      input: { systemId: "sys-1" },
    });
    expect(manageGate.parent?.action).toBe("read");
    expect(manageGate.action).toBe("manage");
  });

  it("classifies the parentRecord mode as recordScoped on the parent type, keeping the own rule", () => {
    const gate = ruleGate({
      procedure: procedure(
        meta([automationAccess.read], { by: "parentRecord", type: foreignResourceType({ qualified: "catalog.system" }), key: "systems" }),
      ),
    });
    expect(gate.kind).toBe("recordScoped");
    expect(gate.objectType).toBe("catalog.system");
    expect(gate.accessRule.id).toBe(automationAccess.read.id);
    // A read-level own rule needs a read-level team grant on some parent.
    expect(gate.action).toBe("read");
  });

  it("recordScoped uses the team action of the own rule level (manage and operate -> manage)", () => {
    const manageGate = ruleGate({
      procedure: procedure(
        meta([automationAccess.manage], { by: "parentRecord", type: foreignResourceType({ qualified: "catalog.system" }), key: "systems" }),
      ),
    });
    expect(manageGate.kind).toBe("recordScoped");
    expect(manageGate.action).toBe("manage");
  });

  // rc.5: the system Checks tab and the guest Home crashed because this threw.
  // A rule-less procedure is now its own gate variant that callers must narrow.
  it("returns the rule-less gate (never throws) when the procedure declares no access rule", () => {
    expect(resolveProcedureGate({ procedure: procedure(meta([])) })).toEqual({
      kind: "noRule",
      userType: "authenticated",
    });
    expect(resolveCallGate({ procedure: procedure(meta([])) }).kind).toBe("noRule");
  });
});
