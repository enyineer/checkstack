/**
 * Guard (proposed guard 1 of the 1.0 extensibility audit): no PLATFORM or
 * FOUNDATION package writes the id of a specific DOMAIN or contributor plugin.
 *
 * The set of ids is DERIVED, never listed: every `pluginId` of the domain
 * plugins (the `DOMAIN_PLUGINS` stems of `dependency-direction.logic.ts`) and of
 * every package under `plugins/`. A string literal in a platform or foundation
 * source that is `<thatPluginId>.<anything>` (a qualified id of one of its
 * resources, hooks, rules, triggers, kinds...) names a contributor, so the
 * platform would special-case it. It scans `core/frontend`, `core/backend`,
 * `core/ui` and the foundation packages too (the older guards skipped them).
 *
 * A legitimate occurrence is listed in {@link ALLOWED} with the reason it is not
 * coupling; a stale entry fails too, so the list cannot rot. Bare ids (`"incident"`)
 * are not scanned: they are ordinary words (a status, a noun in prose).
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  DOMAIN_PLUGINS,
  FOUNDATION_PACKAGES,
  PLATFORM_PLUGINS,
} from "../core/scripts/src/doctor/dependency-direction.logic";

const ROOT = path.join(import.meta.dir, "..");
const FLAVOURS = ["common", "backend", "frontend", "backend-api"] as const;

function pluginIdOf({ dir }: { dir: string }): string | undefined {
  for (const file of ["plugin-metadata.ts", "pluginMetadata.ts"]) {
    const full = path.join(ROOT, dir, "src", file);
    if (!existsSync(full)) continue;
    const match = /pluginId:\s*"([^"]+)"/.exec(readFileSync(full, "utf8"));
    if (match) return match[1];
  }
  return undefined;
}

function domainPluginIds(): Set<string> {
  const ids = new Set<string>();
  for (const stem of DOMAIN_PLUGINS) {
    for (const flavour of FLAVOURS) {
      const id = pluginIdOf({ dir: `core/${stem}-${flavour}` });
      if (id) ids.add(id);
    }
  }
  for (const manifest of new Glob("plugins/*/package.json").scanSync({ cwd: ROOT })) {
    const id = pluginIdOf({ dir: path.dirname(manifest) });
    if (id) ids.add(id);
  }
  return ids;
}

function platformPackageDirs(): string[] {
  const dirs = ["core/frontend", "core/backend"];
  for (const stem of PLATFORM_PLUGINS) {
    for (const flavour of FLAVOURS) dirs.push(`core/${stem}-${flavour}`);
  }
  for (const name of FOUNDATION_PACKAGES) {
    dirs.push(`core/${name.replace("@checkstack/", "")}`);
  }
  return dirs.filter((dir) => existsSync(path.join(ROOT, dir, "package.json")));
}

function stripComments({ text }: { text: string }): string {
  return text.replaceAll(/\/\*[\s\S]*?\*\//g, "").replaceAll(/^\s*\/\/.*$/gm, "");
}

/**
 * `{ plugin, id: "dashboard.widget" }` declares a LOCAL id: it lands under the
 * declaring plugin, so its first word is never another plugin's id.
 */
function stripLocalIds({ text }: { text: string }): string {
  return text.replaceAll(/(\bplugin(?::\s*\w+)?,\s*id:\s*)"[^"]*"/g, '$1""');
}

/** `<file>` -> the `<pluginId>.` prefixes it may name, and why that is not coupling. */
const ALLOWED: ReadonlyArray<{ file: string; reason: string }> = [
  // ---- data, not behaviour: historic ids being UPGRADED ----
  ...[
    "core/automation-backend/src/migration/flapping-to-window.ts",
    "core/automation-backend/src/migration/moved-trigger-ids.ts",
    "core/automation-backend/src/migration/definition-upgrades.ts",
    "core/automation-backend/src/migration/cleared-windows-references.ts",
    "core/automation-backend/src/migration/from-webhook-subscriptions.ts",
  ].map((file) => ({
    file,
    reason:
      "Persisted-data migration: it rewrites ids that stored automations already hold (old trigger and action ids). History cannot be derived from today's registries.",
  })),
  {
    file: "core/auth-backend/src/legacy-default-rules.ts",
    reason:
      "Persisted-data migration of the pre-1.0 default role rules (the rule ids stored in role rows at that time).",
  },
  ...[
    "core/auth-backend/src/legacy-api.ts",
    "core/gitops-backend/src/legacy-api.ts",
    "core/secrets-backend/src/legacy-api.ts",
  ].map((file) => ({
    file,
    reason:
      "Translates calls of 0.x API clients: the ids such a client sends or expects are history and cannot be derived from today's registries.",
  })),
  // ---- access presets: the platform OWNS the preset vocabulary (1.0 access redesign) ----
  {
    file: "core/auth-common/src/guest-presets.ts",
    reason:
      "Guest presets are DATA owned by auth (access redesign decision): a preset names the read rules it grants. A plugin's rules join through its own capability metadata, not this table.",
  },
  {
    file: "core/auth-common/src/role-schemas.ts",
    reason: "Role-schema documentation example (a rule id in a description string).",
  },
  // ---- foreign resource TYPE references (a type string, never an import) ----
  ...[
    "core/auth-backend/src/schema.ts",
    "core/auth-frontend/src/components/access/user-access.logic.ts",
    "core/automation-common/src/entity-ref.ts",
    "core/automation-common/src/capabilities.ts",
    "core/status-page-common/src/parent-resource.ts",
    "core/status-page-common/src/widget-types.ts",
    "core/triage-common/src/access.ts",
    "core/navigation-backend/src/triage-scope.ts",
    "core/test-utils-backend/src/fake-auth.ts",
    "core/problems-frontend/src/pages/ProblemsListPage.tsx",
  ].map((file) => ({
    file,
    reason:
      "`catalog.system` is the universal PARENT resource type (systems are what everything hangs off): platforms name it as a foreign resource type string (`foreignResourceType`) instead of importing catalog, which dependencies.md prescribes. Nothing branches on a contributor's behaviour.",
  })),
  {
    file: "core/auth-frontend/src/lib/team-page.logic.ts",
    reason:
      "Display ORDER of the team page's grant groups: unknown (third-party) resource types sort after these and render from the registered resource kinds. Nothing authorizes on it.",
  },
  {
    file: "core/telemetry-common/src/derive-types.ts",
    reason:
      "telemetry derives its signal types from the stream plugins' resource types; the literal is a documented example of a qualified id in a docblock string.",
  },
  {
    file: "core/telemetry-backend/src/grant-backfill.ts",
    reason:
      "One-shot backfill of the telemetry push grants that existed BEFORE telemetry took them over (persisted legacy rule ids of the three stream plugins).",
  },
  // ---- prose and examples (descriptions, AI guidance, doc strings, script-editor samples) ----
  ...[
    "core/automation-common/src/field-help.ts",
    "core/automation-backend/src/ai/guidance.ts",
    "core/automation-backend/src/ai/automation-connections.ts",
    "core/automation-backend/src/ai/automation-script-tools.ts",
    "core/automation-backend/src/ai/automation-capabilities.ts",
    "core/automation-frontend/src/editor/ScriptTestRenderer.tsx",
    "core/automation-frontend/src/pages/PlaygroundPanel.tsx",
    "core/navigation-backend/src/ai/guidance.ts",
    "core/ui/src/components/CodeEditor/scriptContext.ts",
    "core/api-docs-common/src/overview.ts",
    "core/embed-common/src/widget-declaration.ts",
    "core/pluginmanager-common/src/schemas.ts",
    "core/problems-common/src/triggers.ts",
    "core/notification-common/src/schemas.ts",
    "core/secrets-backend/src/backend-config-store.ts",
    "core/tips-common/src/tour-logic.ts",
  ].map((file) => ({
    file,
    reason:
      "An example id inside a description, AI guidance text, a documented sample or a docblock string. The literal is shown to a reader and never compared against or constructed.",
  })),
];

const allowedFor = ({ file }: { file: string }) =>
  ALLOWED.filter((entry) => entry.file === file);

function offenders(): Array<{ file: string; literals: string[] }> {
  const ids = domainPluginIds();
  const result: Array<{ file: string; literals: string[] }> = [];
  for (const dir of platformPackageDirs()) {
    for (const file of new Glob(`${dir}/src/**/*.{ts,tsx}`).scanSync({ cwd: ROOT })) {
      if (/\.(test|it\.test|stories)\.tsx?$/.test(file)) continue;
      if (/(generated|fixture|test-support)/.test(file)) continue;
      const code = stripLocalIds({
        text: stripComments({ text: readFileSync(path.join(ROOT, file), "utf8") }),
      });
      const literals = new Set<string>();
      for (const match of code.matchAll(/["'`]([a-z0-9-]+)\.[^"'`]*["'`]/g)) {
        if (ids.has(match[1]!)) literals.add(match[0]);
      }
      if (literals.size > 0) result.push({ file, literals: [...literals].toSorted() });
    }
  }
  return result;
}

describe("guard: platform and foundation packages name no contributor plugin id", () => {
  const found = offenders();

  it("derives the plugin ids and scans the platform, foundation and shell packages", () => {
    const ids = domainPluginIds();
    expect(ids.has("catalog")).toBe(true);
    expect(ids.has("healthcheck-http")).toBe(true);
    const dirs = platformPackageDirs();
    for (const dir of ["core/frontend", "core/ui", "core/common", "core/backend-api", "core/frontend-api"]) {
      expect(dirs).toContain(dir);
    }
  });

  it("every occurrence is an allowed, documented one", () => {
    const unexplained = found
      .filter(({ file }) => allowedFor({ file }).length === 0)
      .map(({ file, literals }) => `${file}: ${literals.slice(0, 4).join(" ")}`);
    expect(unexplained).toEqual([]);
  });

  it("keeps no stale allow-list entry", () => {
    const withHits = new Set(found.map(({ file }) => file));
    const stale = ALLOWED.filter(({ file }) => !withHits.has(file)).map(({ file }) => file);
    expect(stale).toEqual([]);
  });

  it("gives every allow-list entry a reason", () => {
    expect(ALLOWED.filter(({ reason }) => reason.trim().length < 30)).toEqual([]);
  });
});
