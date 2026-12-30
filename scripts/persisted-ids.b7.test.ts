import {
  CHECKSTACK_API_VERSION,
  DEPRECATED_CHECKSTACK_API_VERSIONS,
} from "../core/gitops-common/src/namespace";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "bun:test";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";
import baseline from "./persisted-ids.b7.snapshot.json";
import { createCatalogActions } from "../core/catalog-backend/src/automations";
import { createDependencyActions } from "../core/dependency-backend/src/automations";
import { createMaintenanceActions } from "../core/maintenance-backend/src/automations";
import { notificationActions } from "../core/notification-backend/src/automations";

/**
 * Persisted ids that the typed-id refactor (branded ids, definition objects,
 * `defineHook`, entity-derived triggers, framework-enforced GitOps locks, the
 * shared drizzle config) must leave BYTE-IDENTICAL: artifact type ids, entity
 * kinds, trigger event ids, hook ids, GitOps kind names and every drizzle
 * migration file. AI tool names are pinned by `scripts/fixtures/ai-tool-names.json`
 * (checked by `check:ai-surface` against the real tool set, generated tools
 * included), so they are not repeated here. Branding changes TYPES only; each of these
 * strings is stored (automation definitions, `entity_transitions` rows, queue
 * deliveries, provenance rows, saved AI skills, the drizzle migrator's hash
 * table), so a change needs a forward-only migration, never an edit of the
 * snapshot. A new id is fine; a missing or altered one is not.
 *
 * Regenerate ONLY to ADD new entries: `PERSISTED_B7_OUT=/tmp/x.json bun run
 * test scripts/persisted-ids.b7.test.ts`, then merge the new rows by hand.
 */

const ROOT = path.join(import.meta.dir, "..");

/**
 * An action whose produced artifact type changed WITH a forward-only data
 * migration (stored artifact rows and stored references are rewritten). The
 * snapshot keeps the original value; this names the migration that moved it.
 */
const MIGRATED_PRODUCES: Readonly<
  Record<string, { from: string; to: string; migration: string }>
> = {
  "maintenance.clear_system": {
    from: "maintenance.window",
    to: "maintenance.cleared_windows",
    migration:
      "clear_system returned a shape maintenance.window rejects; automation-backend drizzle 0017 re-types its artifact rows and migration/cleared-windows-references.ts rewrites stored artifacts.<id>.window references.",
  },
};

/**
 * Registered kind `apiVersion`s that a coordinated change moved forward. The
 * GitOps manifest apiVersion became `checkstack.dev/v1`. The former spellings
 * are deprecated aliases, and a gitops-backend migration rewrites stored
 * provenance rows. The snapshot keeps the original spelling; this maps it
 * forward, exactly like {@link MIGRATED_PRODUCES}.
 */
const MIGRATED_GITOPS_API_VERSIONS: Readonly<Record<string, string>> =
  Object.fromEntries(
    DEPRECATED_CHECKSTACK_API_VERSIONS.map((old) => [old, CHECKSTACK_API_VERSION]),
  );

/** Rewrite a `pluginId:apiVersion:kind` snapshot id through the migration map. */
function migrateGitopsKindId(id: string): string {
  const [pluginId, apiVersion, ...rest] = id.split(":");
  return [
    pluginId,
    MIGRATED_GITOPS_API_VERSIONS[apiVersion] ?? apiVersion,
    ...rest,
  ].join(":");
}

/**
 * Backend packages that moved directory with their drizzle chain untouched
 * (same files, same bytes). The migration hash table keys on file content, so a
 * move is invisible to a database; the snapshot keeps the old key.
 */
const MOVED_MIGRATION_PACKAGES: Readonly<Record<string, string>> = {
  "core/secrets-backend-local": "plugins/secrets-backend-local",
  "core/secrets-backend-vault": "plugins/secrets-backend-vault",
};

/**
 * Backend packages that were removed together with their chain. Each names how
 * its stored data survives.
 */
const RETIRED_MIGRATION_PACKAGES: Readonly<Record<string, string>> = {
  "core/script-packages-store-postgres":
    "the Postgres blob store plugin was replaced by the Storage platform; script-packages-backend/src/legacy-blob-import.ts reads its script_package_blob_data table once and re-stores every archive (never deleting the old rows).",
};

interface Snapshot {
  migrations: Record<string, { files: string[]; sha: string }>;
  hooks: Record<string, string[]>;
  entityKinds: Record<string, string[]>;
  artifactTypes: string[];
  produces: Record<string, string | null>;
  consumes: Record<string, string[]>;
  triggers: string[];
  gitopsKinds: string[];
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
  "core/status-page-backend-api/src/hooks.ts",
  "core/incident-backend/src/hooks.ts",
  "core/telemetry-backend/src/events.ts",
  "core/telemetry-backend-api/src/hooks.ts",
  "core/gitops-backend-api/src/hooks.ts",
  "core/auth-backend/src/hooks.ts",
  "core/auth-common/src/hooks.ts",
  "core/notification-backend-api/src/hooks.ts",
  "core/dependency-common/src/hooks.ts",
  "core/incident-common/src/hooks.ts",
  "core/slo-common/src/hooks.ts",
  "core/maintenance-common/src/hooks.ts",
  "core/anomaly-common/src/hooks.ts",
  "core/oncall-common/src/hooks.ts",
  "core/triage-common/src/hooks.ts",
  "core/problems-common/src/triggers.ts",
  "core/satellite-common/src/hooks.ts",
  "core/ai-backend-api/src/hooks.ts",
  "core/logstream-backend/src/events/bus-hooks.ts",
  "core/satellite-backend/src/internal-hooks.ts",
  "core/automation-backend-api/src/hooks.ts",
  "core/healthcheck-backend-api/src/hooks.ts",
  "core/script-packages-common/src/hooks.ts",
  "core/signal-backend/src/hooks.ts",
  "core/secrets-common/src/hooks.ts",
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
  };
}

/**
 * The snapshot put the plugin id in front of ids that already carried it
 * (`triage.triage.acknowledge`). The stored id is the one with a single prefix.
 */
const storedId = (id: string) => id.replace(/^([a-z0-9-]+)\.\1\./, "$1.");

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
      if (pkg in RETIRED_MIGRATION_PACKAGES) continue;
      const now = current.migrations[MOVED_MIGRATION_PACKAGES[pkg] ?? pkg];
      expect({ pkg, exists: now !== undefined }).toEqual({ pkg, exists: true });
      expect({ pkg, missing: snapshot.files.filter((f) => !now!.files.includes(f)) }).toEqual({
        pkg,
        missing: [],
      });
      if (now!.files.length === snapshot.files.length) {
        expect({ pkg, sha: now!.sha }).toEqual({ pkg, sha: snapshot.sha });
      }
    }

    // Hooks that moved into their `*-common` / `*-backend-api` package (a hook
    // is data: id + payload schema) are compared at their new home; the ids are
    // unchanged.
    const MOVED_HOOK_MODULES: Record<string, string> = {
      "core/script-packages-backend/src/hooks.ts":
        "core/script-packages-common/src/hooks.ts",
      "core/secrets-backend/src/hooks.ts": "core/secrets-common/src/hooks.ts",
      "core/catalog-backend/src/hooks.ts": "core/catalog-backend-api/src/hooks.ts",
      "core/healthcheck-backend/src/hooks.ts":
        "core/healthcheck-backend-api/src/hooks.ts",
    };
    // A hook id is stored in queue deliveries and subscriptions, so every
    // snapshotted id must still exist in SOME hook module (it may have moved
    // to another file) or be reachable through the `legacyIds` of the hook that
    // replaced it (named in the module source).
    const currentHookIds = new Set(Object.values(current.hooks).flat());
    // Every `legacyIds: [...]` declared by a hook anywhere in the repo's source:
    // the ids a rename keeps draining.
    const legacyHookIds = new Set<string>();
    {
      const walk = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          if (["node_modules", ".tsbuild", "dist", "generated", ".dev"].includes(entry.name)) continue;
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(full);
          else if (/\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) {
            const source = readFileSync(full, "utf8");
            for (const match of source.matchAll(/legacyIds:\s*\[([^\]]*)\]/g)) {
              for (const id of match[1]!.matchAll(/"([^"]+)"/g)) legacyHookIds.add(id[1]!);
            }
          }
        }
      };
      for (const parent of ["core", "plugins"]) walk(path.join(ROOT, parent));
    }
    // Hooks retired because one generic, typed hook replaced them. Deliveries
    // queued under the old id at upgrade time are not drained (the cleanup they
    // carried is idempotent and the deletion migrations drop dangling rows).
    const RETIRED_HOOKS: Record<string, string> = {
      "catalog.environment.removed":
        "replaced by the generic `core.resource.deleted` hook (resourceType catalog.environment)",
      "incident.lifecycle.changed":
        "replaced by `incident.incident.created|updated|resolved|deleted`; the consumers reconcile idempotently and self-heal on the next event, so deliveries queued at upgrade time are not drained",
    };
    for (const [file, ids] of Object.entries(before.hooks)) {
      const now = MOVED_HOOK_MODULES[file] ?? file;
      const missing = ids.filter((id) => {
        if (currentHookIds.has(id) || id in RETIRED_HOOKS) return false;
        return !legacyHookIds.has(id);
      });
      expect({ file, now, missing }).toEqual({ file, now, missing: [] });
    }
    for (const [pluginId, kinds] of Object.entries(before.entityKinds)) {
      expect({ pluginId, kinds: current.entityKinds[pluginId] }).toEqual({
        pluginId,
        kinds,
      });
    }
    for (const key of ["artifactTypes", "triggers"] as const) {
      const have = new Set(current[key]);
      expect({ key, missing: before[key].filter((id) => !have.has(storedId(id))) }).toEqual({
        key,
        missing: [],
      });
    }
    {
      const have = new Set(current.gitopsKinds);
      const missing = before.gitopsKinds
        .map(migrateGitopsKindId)
        .filter((id) => !have.has(id));
      expect({ key: "gitopsKinds", missing }).toEqual({
        key: "gitopsKinds",
        missing: [],
      });
    }
    for (const [action, produced] of Object.entries(before.produces)) {
      const moved = MIGRATED_PRODUCES[action];
      const expected = moved?.from === produced ? moved.to : produced;
      expect({ action, produces: current.produces[storedId(action)] }).toEqual({
        action,
        produces: expected,
      });
    }
    for (const [action, consumed] of Object.entries(before.consumes)) {
      expect({ action, consumes: current.consumes[storedId(action)] }).toEqual({
        action,
        consumes: consumed,
      });
    }
  }, 120_000);
});
