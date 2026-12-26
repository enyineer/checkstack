import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import baseline from "./persisted-ids.b7.snapshot.json";

/**
 * Guard: the hook surface is a public plugin contract at 1.0.
 *
 * Every hook (a `defineHook` result exported from a source module) must:
 * - have an id `<pluginId>.<noun>.<event>`: three dot-separated segments,
 *   lowercase, hyphens only INSIDE a segment, event in past tense (`-ed`);
 * - declare an integer `version` >= 1 and a non-empty `description`;
 * - be unique (no two hooks share an id, no hook's `legacyIds` shadow a live id);
 * - live in its owner's `*-common` or `*-backend-api` package (core hooks, ids
 *   `core.*`, in `@checkstack/backend-api`), never in `@checkstack/common`.
 *   An `internal: true` hook (plumbing between parts of ONE plugin) may live in
 *   the owner's `*-backend` package.
 */
const ROOT = path.join(import.meta.dir, "..");

const SEGMENT = "[a-z][a-z0-9]*(?:-[a-z0-9]+)*";
export const HOOK_ID_PATTERN = new RegExp(`^${SEGMENT}\\.${SEGMENT}\\.${SEGMENT}$`);

interface FoundHook {
  file: string;
  id: string;
  version: unknown;
  description: unknown;
  internal: unknown;
  legacyIds: readonly string[];
  queueId: unknown;
}

function isHook(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Record<string, unknown>).id === "string" &&
    "payload" in value &&
    "bestEffort" in value &&
    "version" in value
  );
}

function collect({ value, out, depth }: { value: unknown; out: Record<string, unknown>[]; depth: number }): void {
  if (isHook(value)) {
    out.push(value);
    return;
  }
  if (depth > 3 || typeof value !== "object" || value === null) return;
  for (const child of Object.values(value)) collect({ value: child, out, depth: depth + 1 });
}

function sourceFilesWithDefineHook(): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", ".tsbuild", "dist", "generated", ".dev"].includes(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (
        /\.ts$/.test(entry.name) &&
        !/\.(test|it\.test)\.ts$/.test(entry.name) &&
        !/test-(utils|fakes|fixtures)/.test(entry.name)
      ) {
        if (fs.readFileSync(full, "utf8").includes("defineHook(")) files.push(full);
      }
    }
  };
  for (const parent of ["core", "plugins"]) {
    const abs = path.join(ROOT, parent);
    for (const pkg of fs.readdirSync(abs, { withFileTypes: true })) {
      const src = path.join(abs, pkg.name, "src");
      if (pkg.isDirectory() && fs.existsSync(src)) walk(src);
    }
  }
  return files.filter((f) => path.relative(ROOT, f) !== "core/common/src/hooks.ts");
}

async function loadHooks(): Promise<FoundHook[]> {
  const found: FoundHook[] = [];
  for (const file of sourceFilesWithDefineHook()) {
    const mod = (await import(file)) as Record<string, unknown>;
    const hooks: Record<string, unknown>[] = [];
    collect({ value: mod, out: hooks, depth: 0 });
    for (const hook of hooks) {
      found.push({
        file: path.relative(ROOT, file),
        id: hook.id as string,
        version: hook.version,
        description: hook.description,
        internal: hook.internal,
        legacyIds: (hook.legacyIds as string[] | undefined) ?? [],
        queueId: hook.queueId,
      });
    }
  }
  return found;
}

function packageOf({ file }: { file: string }): string {
  return file.split("/").slice(0, 2).join("/");
}

describe("hook contract", () => {
  it("id pattern accepts the convention and rejects the old shapes", () => {
    for (const id of ["incident.incident.created", "core.resource.deleted", "healthcheck.check.failed", "statuspage.system-references.announced", "script-packages.sandbox-policy.changed"]) {
      expect({ id, ok: HOOK_ID_PATTERN.test(id) }).toEqual({ id, ok: true });
    }
    for (const id of ["incident.resolved", "dependency.impact_propagated", "ai.toolCalled", "core.accessRules.registered", "a.b.c.d", "Core.a.b"]) {
      expect({ id, ok: HOOK_ID_PATTERN.test(id) }).toEqual({ id, ok: false });
    }
  });

  it("every hook has a conforming id, a version, a description and a legal home", async () => {
    const hooks = await loadHooks();
    expect(hooks.length).toBeGreaterThan(40);
    const problems: string[] = [];
    const seen = new Map<string, string>();
    for (const hook of hooks) {
      const where = `${hook.id} (${hook.file})`;
      if (!HOOK_ID_PATTERN.test(hook.id)) problems.push(`${where}: id is not <pluginId>.<noun>.<event>`);
      else if (!hook.id.split(".")[2]!.endsWith("ed")) problems.push(`${where}: event must be past tense`);
      if (!Number.isInteger(hook.version) || (hook.version as number) < 1) problems.push(`${where}: missing version`);
      if (typeof hook.description !== "string" || hook.description.trim() === "") problems.push(`${where}: missing description`);
      const dup = seen.get(hook.id);
      if (dup) problems.push(`${where}: duplicate of ${dup}`);
      seen.set(hook.id, hook.file);
      const pkg = packageOf({ file: hook.file });
      if (pkg === "core/common") problems.push(`${where}: hooks do not live in @checkstack/common`);
      if (hook.id.startsWith("core.") && pkg !== "core/backend-api") problems.push(`${where}: core.* hooks live in @checkstack/backend-api`);
      if (pkg === "core/backend-api" && !hook.id.startsWith("core.")) problems.push(`${where}: backend-api owns only core.* hooks`);
      const home = /-(common|backend-api)$/.test(pkg) || pkg === "core/backend-api";
      const internalHome = hook.internal === true && /-backend$/.test(pkg);
      if (!home && !internalHome) problems.push(`${where}: public hooks live in the owner's *-common or *-backend-api (internal ones in *-backend)`);
    }
    for (const hook of hooks) {
      // A rename never moves the queue: it stays under the ORIGINAL id (the
      // oldest legacy id), so queued work and old pods keep working.
      const pinned = hook.legacyIds[0] ?? hook.id;
      if (hook.queueId !== pinned) problems.push(`${hook.id}: queueId ${String(hook.queueId)} must be the original id ${pinned}`);
      for (const legacy of hook.legacyIds) {
        if (seen.has(legacy)) problems.push(`${hook.id}: legacy id ${legacy} shadows a live hook`);
      }
    }
    expect(problems).toEqual([]);
  }, 120_000);

  it("the docs name hooks by their current id", async () => {
    const renamed = new Map(
      (await loadHooks()).flatMap((hook) => hook.legacyIds.map((id) => [id, hook.id] as const)),
    );
    // A frontend signal may share a hook's retired id; naming the signal is right.
    const signals = fs.readFileSync(path.join(ROOT, "scripts/persisted-ids.signals.snapshot.json"), "utf8");
    const docs = path.join(ROOT, "docs/src/content/docs");
    const problems: string[] = [];
    for (const file of fs.readdirSync(docs, { recursive: true, encoding: "utf8" })) {
      // The upgrade guides list old ids next to the new ones on purpose.
      if (!/\.mdx?$/.test(file) || path.basename(file).startsWith("upgrading-to-")) continue;
      const text = fs
        .readFileSync(path.join(docs, file), "utf8")
        .split("\n")
        // A line may state the retired id of a renamed hook, and an automation
        // trigger keeps its own persisted id when its hook is renamed.
        .filter((line) => !/legacy id|legacyIds|formerly|old id|trigger/i.test(line))
        .join("\n");
      for (const [old, current] of renamed) {
        if (signals.includes(`"${old}"`)) continue;
        if (text.includes(`\`${old}\``) || text.includes(`"${old}"`)) {
          problems.push(`${file}: "${old}" is now "${current}"`);
        }
      }
    }
    expect(problems).toEqual([]);
  }, 120_000);

  it("every renamed durable hook keeps its pre-rename queue name", async () => {
    const hooks = await loadHooks();
    const live = new Set(hooks.map((hook) => hook.id));
    const queues = new Set(hooks.map((hook) => String(hook.queueId)));
    // `incident.lifecycle.changed` was replaced by four hooks, not renamed.
    const replaced = new Set(["incident.lifecycle.changed", "catalog.environment.removed"]);
    const orphaned: string[] = [];
    for (const ids of Object.values(baseline.hooks as Record<string, string[]>)) {
      for (const id of ids) {
        if (live.has(id) || replaced.has(id)) continue;
        if (!queues.has(id)) orphaned.push(id);
      }
    }
    expect(orphaned).toEqual([]);
  }, 120_000);
});
