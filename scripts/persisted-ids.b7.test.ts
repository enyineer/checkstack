import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "bun:test";
import { captureRegistrations } from "./lib/capture-registrations.ts";
import baseline from "./persisted-ids.b7.snapshot.json";
import { createAiToolRegistry, type RegisteredAiTool } from "../core/ai-backend/src/tool-registry";
import { createRegistryExtensionPoints } from "../core/ai-backend/src/registry-wiring";
import { buildCompositeTools } from "../core/ai-backend/src/tools/composite-tools";
import { createMemoryTools } from "../core/ai-backend/src/tools/memory-tools";
import { createFindToolsTool } from "../core/ai-backend/src/tools/find-tools";
import { buildCatalogAiTools } from "../core/catalog-backend/src/ai/register-ai-tools";
import { buildIncidentAiTools } from "../core/incident-backend/src/ai/register-ai-tools";
import { buildMaintenanceAiTools } from "../core/maintenance-backend/src/ai/register-ai-tools";
import { buildAutomationAiTools } from "../core/automation-backend/src/ai/register-ai-tools";
import { buildHealthcheckAiTools } from "../core/healthcheck-backend/src/ai/register-ai-tools";
import { createSetPatternMutedTool } from "../core/logstream-backend/src/ai/set-pattern-muted-tool";
import { createProposeRoleTool } from "../core/auth-backend/src/ai/propose-role-tool";
import { createBuildingBlocksRegistry } from "../core/dashboards-backend/src/building-blocks";
import { createGetBuildingBlocksTool } from "../core/dashboards-backend/src/ai/building-blocks-tool";
import { createDashboardsProposeTool } from "../core/dashboards-backend/src/ai/propose-tool";
import { createInspectDashboardTool } from "../core/dashboards-backend/src/ai/inspect-tool";
import { pluginMetadata as aiMetadata } from "../core/ai-common/src/plugin-metadata";
import { pluginMetadata as catalogMetadata } from "../core/catalog-common/src/plugin-metadata";
import { pluginMetadata as incidentMetadata } from "../core/incident-common/src/plugin-metadata";
import { pluginMetadata as maintenanceMetadata } from "../core/maintenance-common/src/plugin-metadata";
import { pluginMetadata as automationMetadata } from "../core/automation-common/src/plugin-metadata";
import { pluginMetadata as healthcheckMetadata } from "../core/healthcheck-common/src/plugin-metadata";
import { pluginMetadata as logstreamMetadata } from "../core/logstream-common/src/plugin-metadata";
import { pluginMetadata as authMetadata } from "../core/auth-common/src/plugin-metadata";
import { pluginMetadata as dashboardsMetadata } from "../core/dashboards-common/src/plugin-metadata";
import type { PluginMetadata } from "../core/common/src/index";
import { createCatalogActions } from "../core/catalog-backend/src/automations";
import { createDependencyActions } from "../core/dependency-backend/src/automations";
import { createMaintenanceActions } from "../core/maintenance-backend/src/automations";
import { notificationActions } from "../core/notification-backend/src/automations";

/**
 * Persisted ids that the typed-id refactor (branded ids, definition objects,
 * `defineHook`, entity-derived triggers, framework-enforced GitOps locks, the
 * shared drizzle config) must leave BYTE-IDENTICAL: artifact type ids, entity
 * kinds, trigger event ids, hook ids, GitOps kind names, AI tool names and
 * every drizzle migration file. Branding changes TYPES only; each of these
 * strings is stored (automation definitions, `entity_transitions` rows, queue
 * deliveries, provenance rows, saved AI skills, the drizzle migrator's hash
 * table), so a change needs a forward-only migration, never an edit of the
 * snapshot. A new id is fine; a missing or altered one is not.
 *
 * Regenerate ONLY to ADD new entries: `PERSISTED_B7_OUT=/tmp/x.json bun run
 * test scripts/persisted-ids.b7.test.ts`, then merge the new rows by hand.
 */

const ROOT = path.join(import.meta.dir, "..");

interface Snapshot {
  migrations: Record<string, { files: string[]; sha: string }>;
  hooks: Record<string, string[]>;
  entityKinds: Record<string, string[]>;
  artifactTypes: string[];
  produces: Record<string, string | null>;
  consumes: Record<string, string[]>;
  triggers: string[];
  gitopsKinds: string[];
  tools: string[];
}

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function listFiles({ dir }: { dir: string }): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      for (const child of listFiles({ dir: full })) {
        out.push(path.join(entry, child));
      }
    } else {
      out.push(entry);
    }
  }
  return out.toSorted();
}

function captureMigrations(): Snapshot["migrations"] {
  const result: Snapshot["migrations"] = {};
  for (const group of ["core", "plugins"]) {
    for (const pkg of readdirSync(path.join(ROOT, group)).toSorted()) {
      const dir = path.join(ROOT, group, pkg, "drizzle");
      if (!existsSync(dir)) continue;
      const files = listFiles({ dir });
      const parts = files.map(
        (file) => `${file}:${sha256(readFileSync(path.join(dir, file)))}`,
      );
      result[`${group}/${pkg}`] = {
        files: files.filter((file) => file.endsWith(".sql")),
        sha: sha256(parts.join("\n")),
      };
    }
  }
  return result;
}

/** The id of a definition reference: a bare id, or a definition carrying one. */
function idOf(reference: unknown): string | undefined {
  if (typeof reference === "string") return reference;
  if (typeof reference === "object" && reference !== null) {
    const id = (reference as { id?: unknown }).id;
    if (typeof id === "string") return id;
  }
  return undefined;
}

const HOOK_MODULES = [
  "core/catalog-backend/src/hooks.ts",
  "core/status-page-backend/src/hooks.ts",
  "core/incident-backend/src/hooks.ts",
  "core/telemetry-backend/src/events.ts",
  "core/gitops-backend/src/hooks.ts",
  "core/auth-backend/src/hooks.ts",
  "core/notification-backend/src/hooks.ts",
  "core/dependency-backend/src/hooks.ts",
  "core/ai-backend/src/hooks.ts",
  "core/logstream-backend/src/events/bus-hooks.ts",
  "core/satellite-backend/src/hooks.ts",
  "core/automation-backend/src/hooks.ts",
  "core/healthcheck-backend/src/hooks.ts",
  "core/script-packages-common/src/hooks.ts",
  "core/signal-backend/src/hooks.ts",
  "core/secrets-common/src/hooks.ts",
  "core/slo-backend/src/hooks.ts",
  "core/backend-api/src/hooks.ts",
  "plugins/integration-jira-backend/src/lifecycle/triggers.ts",
];

function collectHookIds({
  value,
  out,
  depth = 0,
}: {
  value: unknown;
  out: string[];
  depth?: number;
}): void {
  if (depth > 3 || typeof value !== "object" || value === null) return;
  const record = value as Record<string, unknown>;
  // A hook is `{ id, ... }` with a string id that is not a trigger/action
  // definition (those carry a `label`).
  if (typeof record.id === "string" && !("label" in record)) {
    out.push(record.id);
    return;
  }
  for (const child of Object.values(record)) {
    collectHookIds({ value: child, out, depth: depth + 1 });
  }
}

async function captureHooks(): Promise<Snapshot["hooks"]> {
  const result: Snapshot["hooks"] = {};
  for (const file of HOOK_MODULES) {
    const module = (await import(path.join(ROOT, file))) as Record<string, unknown>;
    const ids: string[] = [];
    for (const [name, value] of Object.entries(module)) {
      if (name === "default") continue;
      collectHookIds({ value, out: ids });
    }
    result[file] = [...new Set(ids)].toSorted();
  }
  return result;
}

function captureTools(): string[] {
  const registry = createAiToolRegistry();
  const { toolExtensionPoint } = createRegistryExtensionPoints({ registry });
  const register = ({
    tools,
    metadata,
  }: {
    tools: readonly RegisteredAiTool[];
    metadata: PluginMetadata;
  }) => {
    for (const tool of tools) toolExtensionPoint({ plugin: metadata }).register(tool);
  };
  const stub = <T,>() => ({}) as unknown as T;
  register({ tools: buildCompositeTools(), metadata: aiMetadata });
  register({
    tools: createMemoryTools({
      store: stub<Parameters<typeof createMemoryTools>[0]["store"]>(),
      resolver: stub<Parameters<typeof createMemoryTools>[0]["resolver"]>(),
    }),
    metadata: aiMetadata,
  });
  register({
    tools: [createFindToolsTool({ getCandidates: () => [] })],
    metadata: aiMetadata,
  });
  register({ tools: buildCatalogAiTools(), metadata: catalogMetadata });
  register({ tools: buildIncidentAiTools(), metadata: incidentMetadata });
  register({ tools: buildMaintenanceAiTools(), metadata: maintenanceMetadata });
  register({ tools: buildAutomationAiTools(), metadata: automationMetadata });
  register({ tools: buildHealthcheckAiTools(), metadata: healthcheckMetadata });
  register({ tools: [createSetPatternMutedTool()], metadata: logstreamMetadata });
  register({ tools: [createProposeRoleTool()], metadata: authMetadata });
  const blocks = createBuildingBlocksRegistry();
  register({
    tools: [
      createGetBuildingBlocksTool({ registry: blocks }),
      createDashboardsProposeTool({ registry: blocks }),
      createInspectDashboardTool({ baseUrl: () => "http://localhost:3000" }),
    ],
    metadata: dashboardsMetadata,
  });
  return registry.getTools().map((tool) => tool.name).toSorted();
}

async function capture(): Promise<Snapshot> {
  const captured = await captureRegistrations({ root: ROOT });
  const artifactTypes = new Set<string>();
  const produces: Record<string, string | null> = {};
  const consumes: Record<string, string[]> = {};
  const triggers = new Set<string>();
  const gitopsKinds = new Set<string>();
  const entityKinds: Record<string, string[]> = {};

  for (const { pluginId, id, definition } of captured.definitions) {
    const def = definition as Record<string, unknown>;
    if (def === null || typeof def !== "object") continue;
    const qualified = `${pluginId}.${id}`;
    // Artifact types carry a zod `schema` and a `label` but no `config`.
    if (
      "schema" in def &&
      "label" in def &&
      !("config" in def) &&
      typeof def.execute !== "function"
    ) {
      artifactTypes.add(qualified);
    }
    if (typeof def.execute === "function") {
      const local = idOf(def.produces);
      produces[qualified] = local === undefined ? null : `${pluginId}.${local}`;
      consumes[qualified] = ((def.consumes as unknown[] | undefined) ?? [])
        .map((entry) => idOf(entry))
        .filter((entry): entry is string => entry !== undefined);
    }
    if ("payloadSchema" in def || "payload" in def) triggers.add(qualified);
  }
  // Actions a plugin builds from services in `afterPluginsReady` (the harness
  // does not run that phase): build them with stub services.
  const lateActions: Array<{ pluginId: string; actions: unknown[] }> = [
    { pluginId: "catalog", actions: createCatalogActions({} as never) },
    { pluginId: "dependency", actions: createDependencyActions({} as never) },
    { pluginId: "maintenance", actions: createMaintenanceActions({} as never) },
    { pluginId: "notification", actions: notificationActions },
  ];
  for (const { pluginId, actions } of lateActions) {
    for (const action of actions as Array<Record<string, unknown>>) {
      const qualified = `${pluginId}.${String(action.id)}`;
      const local = idOf(action.produces);
      produces[qualified] = local === undefined ? null : `${pluginId}.${local}`;
      consumes[qualified] = ((action.consumes as unknown[] | undefined) ?? [])
        .map((entry) => idOf(entry))
        .filter((entry): entry is string => entry !== undefined);
    }
  }
  for (const { pluginId, method, arg } of captured.calls) {
    const record = arg as Record<string, unknown> | null;
    if (typeof record !== "object" || record === null) continue;
    if (method === "defineEntity") {
      (entityKinds[pluginId] ??= []).push(String(record.kind));
      // Entity-driven triggers are declared on the entity and qualified by the
      // owning plugin, exactly as the standalone registration used to do.
      const declared = Array.isArray(record.triggers) ? record.triggers : [];
      for (const trigger of declared as Array<{ id?: unknown }>) {
        triggers.add(`${pluginId}.${String(trigger.id)}`);
      }
      continue;
    }
    if (
      typeof record.apiVersion === "string" &&
      typeof record.kind === "string" &&
      /^register/.test(method)
    ) {
      const namespace =
        typeof record.namespace === "string" ? `+${record.namespace}` : "";
      gitopsKinds.add(`${pluginId}:${record.apiVersion}:${record.kind}${namespace}`);
    }
  }
  for (const kinds of Object.values(entityKinds)) kinds.sort();
  return {
    migrations: captureMigrations(),
    hooks: await captureHooks(),
    entityKinds,
    artifactTypes: [...artifactTypes].toSorted(),
    produces,
    consumes,
    triggers: [...triggers].toSorted(),
    gitopsKinds: [...gitopsKinds].toSorted(),
    tools: captureTools(),
  };
}

describe("typed-id refactor keeps every persisted id byte-identical", () => {
  it("matches the pre-refactor snapshot", async () => {
    const current = await capture();
    if (process.env.PERSISTED_B7_OUT) {
      writeFileSync(
        process.env.PERSISTED_B7_OUT,
        JSON.stringify(current, null, 1) + "\n",
      );
    }
    const before = baseline as unknown as Snapshot;

    // Drizzle migrations are append-only: every folder keeps its files, and a
    // folder nobody added to keeps its exact bytes.
    for (const [pkg, snapshot] of Object.entries(before.migrations)) {
      const now = current.migrations[pkg];
      expect({ pkg, exists: now !== undefined }).toEqual({ pkg, exists: true });
      expect({ pkg, missing: snapshot.files.filter((f) => !now!.files.includes(f)) }).toEqual({
        pkg,
        missing: [],
      });
      if (now!.files.length === snapshot.files.length) {
        expect({ pkg, sha: now!.sha }).toEqual({ pkg, sha: snapshot.sha });
      }
    }

    // Hooks that moved into their `*-common` package (a hook is data: id +
    // payload schema) are compared at their new home; the ids are unchanged.
    const MOVED_HOOK_MODULES: Record<string, string> = {
      "core/script-packages-backend/src/hooks.ts":
        "core/script-packages-common/src/hooks.ts",
      "core/secrets-backend/src/hooks.ts": "core/secrets-common/src/hooks.ts",
    };
    for (const [file, ids] of Object.entries(before.hooks)) {
      const now = MOVED_HOOK_MODULES[file] ?? file;
      expect({ file, hooks: current.hooks[now] }).toEqual({ file, hooks: ids });
    }
    for (const [pluginId, kinds] of Object.entries(before.entityKinds)) {
      expect({ pluginId, kinds: current.entityKinds[pluginId] }).toEqual({
        pluginId,
        kinds,
      });
    }
    for (const key of ["artifactTypes", "triggers", "gitopsKinds", "tools"] as const) {
      const have = new Set(current[key]);
      expect({ key, missing: before[key].filter((id) => !have.has(id)) }).toEqual({
        key,
        missing: [],
      });
    }
    for (const [action, produced] of Object.entries(before.produces)) {
      expect({ action, produces: current.produces[action] }).toEqual({
        action,
        produces: produced,
      });
    }
    for (const [action, consumed] of Object.entries(before.consumes)) {
      expect({ action, consumes: current.consumes[action] }).toEqual({
        action,
        consumes: consumed,
      });
    }
  }, 120_000);
});
