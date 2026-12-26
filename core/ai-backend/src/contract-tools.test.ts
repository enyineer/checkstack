import { mintToolName } from "@checkstack/common";
import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { defineAccessRule, defineAiToolRef, proc } from "@checkstack/common";
import { type RegisteredAiTool } from "@checkstack/ai-backend-api";
import { createAiToolRegistry } from "./tool-registry";
import { createContractToolSync } from "./contract-tools";
import { serializeTool } from "./serializer";
import { describeMcpTool } from "./mcp/tool-descriptor";

const incidentRead = defineAccessRule({ plugin: { pluginId: "incident" }, label: "Incident", labelPlural: "Incidents", resource: "incident", level: "read", description: "View incidents" });

const refOf = (name: string) =>
  defineAiToolRef({ plugin: { pluginId: name.split(".")[0] }, id: name.split(".")[1] });

const listIncidents = proc({
  userType: "authenticated",
  docs: { summary: "Test procedure" },
  access: [incidentRead],
  ai: { label: "Test tool", effect: "read", description: "List incidents.", id: "incident.list" },
}).input(z.object({}));

const getIncident = proc({
  userType: "authenticated",
  docs: { summary: "Test procedure" },
  access: [incidentRead],
  ai: {
    label: "Test tool",
    effect: "read",
    description: "Get one incident. Ids come from {{tool:incident.list}}.",
  },
}).input(z.object({ id: z.string() }));

const deleteIncident = proc({
  userType: "authenticated",
  docs: { summary: "Test procedure" },
  access: [incidentRead],
  ai: { label: "Test tool", effect: "destructive", description: "Delete an incident." },
}).input(z.object({ id: z.string() }));

function handAuthored(name: string): RegisteredAiTool {
  return {
    id: name,
    label: "Test tool",
    description: "hand-authored",
    effect: "mutate",
    input: z.object({}),
    requiredAccessRules: [],
    execute: () => Promise.resolve({}),
  };
}

function setup(initial: Record<string, Record<string, unknown>>) {
  const contracts = new Map<string, unknown>(Object.entries(initial));
  const registry = createAiToolRegistry();
  const errors: string[] = [];
  const sync = createContractToolSync({
    registry,
    getContracts: () => contracts,
    logger: { error: (message: string) => errors.push(message), debug: () => {} },
  });
  return { contracts, registry, sync, errors };
}

const listRuns = proc({
  userType: "authenticated",
  docs: { summary: "Test procedure" },
  access: [incidentRead],
  ai: { label: "Test tool", effect: "read", description: "List runs." },
})
  .input(
    z.object({
      automationId: z.string().optional(),
      limit: z.number().int().default(50),
      offset: z.number().int().default(0),
    }),
  )
  .output(z.object({ total: z.number(), offset: z.number().default(0) }));

describe("projected tool input schemas", () => {
  test("do not advertise defaulted fields as required (strict MCP clients)", () => {
    const { registry, sync } = setup({ incident: { listRuns } });
    sync.sync();
    const tool = registry.findTool("incident_listRuns");
    expect(tool).toBeDefined();
    if (!tool) return;
    // Both transports' descriptors: the serializer and the MCP tools/list entry.
    for (const inputSchema of [
      serializeTool({ tool }).inputSchema,
      describeMcpTool({ tool }).inputSchema,
    ]) {
      const schema = inputSchema as { required?: string[] };
      expect(schema.required ?? []).toEqual([]);
    }
    // Output schemas stay in output mode: a parsed result always has the default.
    const output = serializeTool({ tool }).outputSchema as {
      required?: string[];
    };
    expect(output.required).toEqual(["total", "offset"]);
  });
});

describe("createContractToolSync", () => {
  test("registers a tool for every procedure with ai.effect", () => {
    const { registry, sync } = setup({
      incident: { listIncidents, getIncident, deleteIncident },
    });
    const report = sync.sync();

    expect(report.registered.sort()).toEqual([
      "incident_deleteIncident",
      "incident_getIncident",
      "incident_list",
    ]);
    const list = registry.findTool("incident_list");
    expect(list?.effect).toBe("read");
    expect(list?.requiredAccessRules).toEqual(["incident.incident.read"]);
    expect(registry.findTool("incident_deleteIncident")?.effect).toBe(
      "destructive",
    );
  });

  test("resolves {{tool:...}} placeholders against projected tools and aliases", () => {
    const { registry, sync } = setup({ incident: { listIncidents, getIncident } });
    const report = sync.sync();
    expect(report.unresolvedPlaceholders).toEqual([]);
    expect(registry.findTool("incident_getIncident")?.description).toBe(
      "Get one incident. Ids come from incident_list.",
    );
    // The default name still resolves although the tool overrides its name.
    expect(registry.resolveName("incident.listIncidents")).toBe(mintToolName("incident_list"));
  });

  test("is idempotent: an unchanged contract map registers nothing new", () => {
    const { sync } = setup({ incident: { listIncidents } });
    expect(sync.sync().registered).toHaveLength(1);
    const second = sync.sync();
    expect(second.registered).toEqual([]);
    expect(second.removed).toEqual([]);
  });

  test("picks up a runtime-installed plugin and drops an uninstalled one", () => {
    const { contracts, registry, sync } = setup({ incident: { listIncidents } });
    sync.sync();

    contracts.set("billing", {
      listInvoices: proc({
    access: [],
        userType: "user",
        docs: { summary: "Test procedure" },
        ai: { label: "Test tool", effect: "read", description: "List invoices." },
      }),
    });
    expect(sync.sync().registered).toEqual(["billing_listInvoices"]);
    expect(registry.hasTool(mintToolName("billing_listInvoices"))).toBe(true);

    contracts.delete("billing");
    const removed = sync.sync();
    expect(removed.removed).toEqual(["billing_listInvoices"]);
    expect(registry.hasTool(mintToolName("billing_listInvoices"))).toBe(false);
    expect(registry.hasTool(mintToolName("incident_list"))).toBe(true);
  });

  test("a contract procedure is re-registered when its plugin is reloaded", () => {
    const { contracts, registry, sync } = setup({ incident: { listIncidents } });
    sync.sync();
    const before = registry.findTool("incident_list");

    const reloaded = proc({
    access: [],
      userType: "authenticated",
      docs: { summary: "Test procedure" },
      ai: { label: "Test tool", effect: "read", description: "New text.", id: "incident.list" },
    });
    contracts.set("incident", { listIncidents: reloaded });
    const report = sync.sync();

    expect(report.registered).toEqual(["incident_list"]);
    expect(registry.findTool("incident_list")?.description).toBe("New text.");
    expect(registry.findTool("incident_list")).not.toBe(before);
  });

  test("never overwrites a hand-authored tool: the clash is reported", () => {
    const { registry, sync, errors } = setup({ incident: { listIncidents } });
    registry.register(handAuthored("incident.list"));
    const report = sync.sync();

    expect(report.registered).toEqual([]);
    expect(report.invalid[0]?.reason).toContain("clashes with a hand-authored");
    expect(registry.findTool("incident_list")?.description).toBe("hand-authored");
    expect(errors.length).toBeGreaterThan(0);
  });

  test("handTool must name a registered hand-authored tool", () => {
    const covered = proc({
    access: [],
      operationType: "mutation",
      userType: "authenticated",
      docs: { summary: "Test procedure" },
      ai: { handTool: refOf("automation.propose") },
    });
    const dangling = proc({
    access: [],
      operationType: "mutation",
      userType: "authenticated",
      docs: { summary: "Test procedure" },
      ai: { handTool: refOf("automation.ghost") },
    });
    const { registry, sync, errors } = setup({
      automation: { covered, dangling },
    });
    registry.register(handAuthored("automation.propose"));

    const report = sync.sync();

    expect(report.danglingHandTools).toEqual([
      {
        pluginId: "automation",
        procedureKey: "dangling",
        handTool: "automation.ghost",
      },
    ]);
    expect(errors.some((message) => message.includes("automation.ghost"))).toBe(
      true,
    );
  });

  test("a covered procedure's <plugin>.<key> resolves to its hand-authored tool", () => {
    const covered = proc({
      access: [],
      operationType: "mutation",
      userType: "authenticated",
      docs: { summary: "Test procedure" },
      ai: { handTool: refOf("automation.propose") },
    });
    const user = proc({
      access: [],
      userType: "authenticated",
      docs: { summary: "Test procedure" },
      ai: {
        label: "Test tool",
        effect: "read",
        description: "Use {{tool:automation.createAutomation}} to write.",
      },
    });
    const { contracts, registry, sync } = setup({
      automation: { createAutomation: covered, user },
    });
    registry.register(handAuthored("automation.propose"));

    const report = sync.sync();

    expect(report.unresolvedPlaceholders).toEqual([]);
    expect(registry.resolveName("automation.createAutomation")).toBe(
      mintToolName("automation_propose"),
    );
    expect(registry.findTool("automation_user")?.description).toBe(
      "Use automation_propose to write.",
    );

    // The alias goes away with the declaration.
    contracts.set("automation", { user });
    sync.sync();
    expect(registry.resolveName("automation.createAutomation")).toBeUndefined();
  });

  test("a projected tool cannot satisfy handTool (it must be hand-authored)", () => {
    const covered = proc({
    access: [],
      operationType: "mutation",
      userType: "authenticated",
      docs: { summary: "Test procedure" },
      ai: { handTool: refOf("incident.list") },
    });
    const { sync } = setup({ incident: { listIncidents, covered } });
    expect(sync.sync().danglingHandTools).toHaveLength(1);
  });

  test("reports a description that references an unknown tool", () => {
    const broken = proc({
    access: [],
      userType: "authenticated",
      docs: { summary: "Test procedure" },
      ai: { label: "Test tool", effect: "read", description: "See {{tool:ghost.tool}}." },
    });
    const { sync, errors } = setup({ incident: { broken } });
    expect(sync.sync().unresolvedPlaceholders).toEqual([
      { toolName: "incident_broken", reference: "ghost.tool" },
    ]);
    expect(errors.some((message) => message.includes("ghost.tool"))).toBe(true);
  });
});
