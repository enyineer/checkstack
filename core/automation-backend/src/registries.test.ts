import { testPluginMetadata } from "@checkstack/common";
import { defineArtifactType } from "@checkstack/automation-backend-api";
import { describe, it, expect, beforeEach } from "bun:test";
import { z } from "zod";
import {
  defineHook,
  Versioned,
  unregisterAllRegistriesByOwner,
} from "@checkstack/backend-api";
import type { RpcClient } from "@checkstack/backend-api";
import {
  createTriggerRegistry,
  type TriggerRegistry,
} from "./trigger-registry";
import {
  createActionRegistry,
  type ActionRegistry,
} from "./action-registry";
import {
  createArtifactTypeRegistry,
  type ArtifactTypeRegistry,
} from "./artifact-type-registry";
import type { ActionDefinition, ActionExecutionContext, ArtifactTypeDefinition, TriggerDefinition } from "@checkstack/automation-backend-api";
import { createMockRpcClient } from "@checkstack/test-utils-backend";
import { defineAction, defineTrigger } from "@checkstack/automation-backend-api";

const testPlugin = testPluginMetadata({ pluginId: "test-plugin" });
const otherPlugin = testPluginMetadata({ pluginId: "other-plugin" });

// ─── Shared fixtures ────────────────────────────────────────────────────

const incidentPayload = z.object({
  incidentId: z.string(),
  severity: z.enum(["info", "degraded", "critical"]),
});
const incidentHook = defineHook({ plugin: { pluginId: "incident" }, id: "created", payload: z.custom<z.infer<typeof incidentPayload>>() });

const jiraConfig = z.object({
  projectKey: z.string().max(100).describe("Project"),
  summary: z.string().max(500).describe("Summary"),
});

const jiraIssueData = z.object({
  issueKey: z.string(),
  url: z.string(),
});

// ─── Trigger registry ───────────────────────────────────────────────────

describe("TriggerRegistry", () => {
  let registry: TriggerRegistry;
  beforeEach(() => {
    registry = createTriggerRegistry();
  });

  it("registers a hook-backed trigger with fully qualified id", () => {
    const def = defineTrigger({
      id: "incident.created",
      label: "Incident created",
      category: "Incidents",
      payloadSchema: incidentPayload,
      hook: incidentHook,
      contextKey: ({ payload: p }) => p.incidentId,
    });
    registry.register(def, testPlugin);

    expect(registry.hasTrigger("test-plugin.incident.created")).toBe(true);
    const t = registry.getTrigger("test-plugin.incident.created");
    expect(t?.qualifiedId).toBe("test-plugin.incident.created");
    expect(t?.ownerPluginId).toBe("test-plugin");
    expect(t?.category).toBe("Incidents");
    expect(t?.hook).toBe(incidentHook);
  });

  it("keeps the category a trigger declares (it is required)", () => {
    registry.register(
      defineTrigger({ category: "Test",
        id: "x",
        label: "X",
        payloadSchema: incidentPayload,
        hook: incidentHook,
      }),
      testPlugin,
    );
    expect(registry.getTrigger("test-plugin.x")?.category).toBe("Test");
  });

  it("keeps the picker group a trigger declares, absent by default", () => {
    registry.register(
      defineTrigger({ category: "Test",
        id: "featured",
        label: "Featured",
        pickerGroup: "outcomes",
        payloadSchema: incidentPayload,
        hook: incidentHook,
      }),
      testPlugin,
    );
    registry.register(
      defineTrigger({ category: "Test",
        id: "plain",
        label: "Plain",
        payloadSchema: incidentPayload,
        hook: incidentHook,
      }),
      testPlugin,
    );
    expect(registry.getTrigger("test-plugin.featured")?.pickerGroup).toBe("outcomes");
    expect(registry.getTrigger("test-plugin.plain")?.pickerGroup).toBeUndefined();
  });

  it("generates JSON Schema from zod payload schema", () => {
    registry.register(
      defineTrigger({ category: "Test",
        id: "x",
        label: "X",
        payloadSchema: incidentPayload,
        hook: incidentHook,
      }),
      testPlugin,
    );
    const jsonSchema = registry.getTrigger("test-plugin.x")?.payloadJsonSchema;
    expect(jsonSchema).toBeDefined();
    expect(jsonSchema?.type).toBe("object");
  });

  it("preserves the contextKey extractor", () => {
    registry.register(
      defineTrigger({ category: "Test",
        id: "x",
        label: "X",
        payloadSchema: incidentPayload,
        hook: incidentHook,
        contextKey: ({ payload: p }) => p.incidentId,
      }),
      testPlugin,
    );
    const t = registry.getTrigger("test-plugin.x");
    expect(
      t?.contextKey?.({ payload: { incidentId: "inc-42", severity: "critical" } }),
    ).toBe("inc-42");
  });

  it("rejects a trigger without hook or setup (unreachable)", () => {
    expect(() =>
      registry.register(
        defineTrigger({ category: "Test",
          id: "broken",
          label: "Broken",
          payloadSchema: incidentPayload,
        }),
        testPlugin,
      ),
    ).toThrow(/neither a hook nor a setup callback/);
  });

  it("rejects duplicate registrations", () => {
    const def = defineTrigger({ category: "Test",
      id: "dup",
      label: "D",
      payloadSchema: incidentPayload,
      hook: incidentHook,
    });
    registry.register(def, testPlugin);
    expect(() => registry.register(def, testPlugin)).toThrow(
      /Duplicate automation\.trigger "test-plugin\.dup"/,
    );
  });

  it("drops an uninstalled plugin's triggers, leaving others", () => {
    const def = defineTrigger({ category: "Test",
      id: "gone",
      label: "G",
      payloadSchema: incidentPayload,
      hook: incidentHook,
    });
    registry.register(def, testPluginMetadata({ pluginId: "trigger-uninstalled" }));
    registry.register(def, otherPlugin);
    unregisterAllRegistriesByOwner({ pluginId: "trigger-uninstalled" });
    expect(registry.hasTrigger("trigger-uninstalled.gone")).toBe(false);
    expect(registry.hasTrigger("other-plugin.gone")).toBe(true);
  });

  it("namespaces by plugin id (no collision across plugins)", () => {
    const def = defineTrigger({ category: "Test",
      id: "x",
      label: "X",
      payloadSchema: incidentPayload,
      hook: incidentHook,
    });
    registry.register(def, testPlugin);
    registry.register(def, otherPlugin);
    expect(registry.getTriggers().map((t) => t.qualifiedId).sort()).toEqual([
      "other-plugin.x",
      "test-plugin.x",
    ]);
  });

  it("groups triggers by category", () => {
    registry.register(
      defineTrigger({
        id: "a",
        label: "A",
        category: "Incidents",
        payloadSchema: incidentPayload,
        hook: incidentHook,
      }),
      testPlugin,
    );
    registry.register(
      defineTrigger({
        id: "b",
        label: "B",
        category: "Time",
        payloadSchema: incidentPayload,
        hook: incidentHook,
      }),
      testPlugin,
    );
    const byCat = registry.getTriggersByCategory();
    expect(byCat.size).toBe(2);
    expect(byCat.get("Incidents")?.length).toBe(1);
    expect(byCat.get("Time")?.length).toBe(1);
  });

  it("supports setup-backed (non-hook) triggers", () => {
    let cleanupCalled = false;
    registry.register(
      defineTrigger({ category: "Test",
        id: "time.cron",
        label: "Cron",
        payloadSchema: z.object({ scheduledAt: z.string() }),
        config: new Versioned({
          version: 1,
          schema: z.object({ pattern: z.string().max(200).describe("Pattern") }),
        }),
        setup: async () => async () => {
          cleanupCalled = true;
        },
      }),
      testPlugin,
    );

    const t = registry.getTrigger("test-plugin.time.cron");
    expect(t?.setup).toBeDefined();
    expect(t?.configJsonSchema).toBeDefined();
    expect(cleanupCalled).toBe(false);
  });
});

// ─── Action registry ────────────────────────────────────────────────────

describe("ActionRegistry", () => {
  let registry: ActionRegistry;
  beforeEach(() => {
    registry = createActionRegistry();
  });

  const jiraCreate = defineAction({
    id: "jira.create_issue",
    label: "Create Jira issue",
    category: "Jira",
    config: new Versioned({ version: 1, schema: jiraConfig }),
    // The registry qualifies the artifact id with the plugin id.
    produces: defineArtifactType({
      id: "issue",
      label: "Issue",
      schema: z.unknown(),
    }),
    execute: async () => ({ success: true }),
  });

  it("registers an action with namespaced id and qualifies its produces", () => {
    registry.register(jiraCreate, testPlugin);
    expect(registry.hasAction("test-plugin.jira.create_issue")).toBe(true);
    const a = registry.getAction("test-plugin.jira.create_issue");
    expect(a?.qualifiedId).toBe("test-plugin.jira.create_issue");
    expect(a?.ownerPluginId).toBe("test-plugin");
    // `produces` is qualified with the owning plugin, matching how the
    // artifact-type registry qualifies the artifact type's own id.
    expect(a?.produces).toBe("test-plugin.issue");
  });

  it("generates JSON Schema from zod config", () => {
    registry.register(jiraCreate, testPlugin);
    const a = registry.getAction("test-plugin.jira.create_issue");
    expect(a?.configJsonSchema).toBeDefined();
    expect(a?.configJsonSchema?.type).toBe("object");
  });

  it("rejects duplicate registrations", () => {
    registry.register(jiraCreate, testPlugin);
    expect(() => registry.register(jiraCreate, testPlugin)).toThrow(
      /Duplicate automation\.action "test-plugin\.jira\.create_issue"/,
    );
  });

  it("drops an uninstalled plugin's actions, leaving others", () => {
    registry.register(jiraCreate, testPluginMetadata({ pluginId: "action-uninstalled" }));
    registry.register(jiraCreate, otherPlugin);
    unregisterAllRegistriesByOwner({ pluginId: "action-uninstalled" });
    expect(registry.hasAction("action-uninstalled.jira.create_issue")).toBe(false);
    expect(registry.hasAction("other-plugin.jira.create_issue")).toBe(true);
  });

  it("groups actions by category", () => {
    registry.register(jiraCreate, testPlugin);
    registry.register(
      defineAction({
        id: "incident.create",
        label: "Create incident",
        category: "Incident",
        config: new Versioned({ version: 1, schema: z.object({}) }),
        execute: async () => ({ success: true }),
      }),
      testPlugin,
    );

    const byCat = registry.getActionsByCategory();
    expect(byCat.size).toBe(2);
    expect(byCat.get("Jira")?.length).toBe(1);
    expect(byCat.get("Incident")?.length).toBe(1);
  });

  it("calls execute with the typed context shape", async () => {
    let captured: ActionExecutionContext<z.infer<typeof jiraConfig>> | undefined;
    registry.register(
      defineAction({ category: "Test",
        id: "captured",
        label: "Captured",
        config: new Versioned({ version: 1, schema: jiraConfig }),
        execute: async (ctx) => {
          captured = ctx;
          return { success: true };
        },
      }),
      testPlugin,
    );

    const a = registry.getAction("test-plugin.captured");
    const result = await a?.execute({
      config: { projectKey: "PROJ", summary: "Test" },
      consumedArtifacts: {},
      runId: "r-1",
      automationId: "a-1",
      contextKey: null,
      logger: {
        debug: () => {},
        info: () => {},
        warn: () => {},
        error: () => {},
      } as unknown as ActionExecutionContext<unknown>["logger"],
      getService: async () => {
        throw new Error("no service in test");
      },
      rpcClient: createMockRpcClient(),
    });

    expect(result?.success).toBe(true);
    expect(captured?.config.projectKey).toBe("PROJ");
  });
});

// ─── Artifact-type registry ─────────────────────────────────────────────

describe("ArtifactTypeRegistry", () => {
  let registry: ArtifactTypeRegistry;
  beforeEach(() => {
    registry = createArtifactTypeRegistry();
  });

  const jiraIssue = defineArtifactType({
    id: "issue",
    label: "Jira issue",
    schema: jiraIssueData,
  });

  it("registers an artifact type with namespaced id", () => {
    registry.register(jiraIssue, testPluginMetadata({ pluginId: "jira" }));
    expect(registry.hasArtifactType("jira.issue")).toBe(true);
    const t = registry.getArtifactType("jira.issue");
    expect(t?.qualifiedId).toBe("jira.issue");
    expect(t?.ownerPluginId).toBe("jira");
  });

  it("generates JSON Schema from zod schema", () => {
    registry.register(jiraIssue, testPluginMetadata({ pluginId: "jira" }));
    const t = registry.getArtifactType("jira.issue");
    expect(t?.jsonSchema).toBeDefined();
    expect(t?.jsonSchema?.type).toBe("object");
  });

  it("rejects duplicates", () => {
    registry.register(jiraIssue, testPluginMetadata({ pluginId: "jira" }));
    expect(() =>
      registry.register(jiraIssue, testPluginMetadata({ pluginId: "jira" })),
    ).toThrow(/Duplicate automation\.artifactType "jira\.issue"/);
  });

  it("drops an uninstalled plugin's artifact types, leaving others", () => {
    registry.register(jiraIssue, testPluginMetadata({ pluginId: "artifact-uninstalled" }));
    registry.register(jiraIssue, testPluginMetadata({ pluginId: "jira" }));
    unregisterAllRegistriesByOwner({ pluginId: "artifact-uninstalled" });
    expect(registry.hasArtifactType("artifact-uninstalled.issue")).toBe(false);
    expect(registry.hasArtifactType("jira.issue")).toBe(true);
  });

  it("returns all registered types", () => {
    registry.register(jiraIssue, testPluginMetadata({ pluginId: "jira" }));
    registry.register(
      defineArtifactType({
        id: "message",
        label: "Teams message",
        schema: z.object({ messageId: z.string() }),
      }),
      testPluginMetadata({ pluginId: "teams" }),
    );
    expect(registry.getArtifactTypes().map((t) => t.qualifiedId).sort()).toEqual([
      "jira.issue",
      "teams.message",
    ]);
  });
});
