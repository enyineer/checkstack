import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { Glob } from "bun";
import {
  auditFieldAnchors,
  auditSettingsForms,
  findFieldAnchors,
  findRenderedSettings,
  findSettingsDeclarations,
  type SettingsDeclaration,
} from "./check-settings-forms.logic.ts";

/**
 * Guard 3 (critic-3 section 5): every `defineSettings` has a frontend page
 * that renders it through `SettingsForm` / `SchemaForm`, so the page cannot
 * drift from the schema the backend stores and agents validate (this caught
 * the MCP server tab, the platform notification defaults dialog, the
 * findability page and the queue lag thresholds, which had no form at all).
 *
 * Strict, no baseline. A settings object with no UI BY DESIGN is listed below
 * with the reason; an entry that stops being true fails the test.
 */

const ROOT = join(import.meta.dir, "..");

/** Settings that have no page by design, with the reason. */
const NO_UI_BY_DESIGN: Readonly<Record<string, string>> = {
  "@checkstack/backend#activePluginPointerSettings":
    "Internal pointer to the active queue provider; written by queue.updateConfiguration, whose provider form is the Queue section.",
  "@checkstack/backend#activeCachePointerSettings":
    "Internal pointer to the active cache provider; written by cache.updateConfiguration, whose provider form is the Cache section.",
  "@checkstack/backend-api#globalSandboxDefaultSettings":
    "Backend-only store of the global sandbox default; edited through script-packages' setSandboxPolicy (merged with per-item overrides and relayed to satellites), not as a plain settings set.",
  "@checkstack/secrets-backend#backendConfigSettings":
    "Internal store of the active secrets backend; written by secrets.setBackendConfig, which tests the backend before saving and encrypts its credential.",
  "@checkstack/secrets-backend-vault#vaultConfigSettings":
    "Internal store of the Vault connection; written by the secrets backend config flow (tested and encrypted before saving), never edited as a plain settings set.",
};

const DECLARATION_PATTERNS = ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"];
const FRONTEND_PATTERNS = ["core/*-frontend/src/**/*.tsx", "plugins/*/src/**/*.tsx"];

function isSkipped(file: string): boolean {
  return /\.(?:test|stories)\.tsx?$/.test(file) || file.includes("/generated/");
}

/** The package name of the workspace package a file belongs to. */
function packageNameOf(file: string): string {
  let dir = dirname(join(ROOT, file));
  while (dir.startsWith(ROOT) && dir !== ROOT) {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      return (JSON.parse(readFileSync(manifest, "utf8")) as { name: string }).name;
    }
    dir = dirname(dir);
  }
  return relative(ROOT, dirname(join(ROOT, file)));
}

async function scan(patterns: readonly string[]): Promise<string[]> {
  const files: string[] = [];
  for (const pattern of patterns) {
    for await (const file of new Glob(pattern).scan(ROOT)) {
      if (!isSkipped(file)) files.push(file);
    }
  }
  return files;
}

describe("every defineSettings has a settings form", () => {
  test("rendered through SettingsForm / SchemaForm, or allowlisted with a reason", async () => {
    const declarations: SettingsDeclaration[] = [];
    for (const file of await scan(DECLARATION_PATTERNS)) {
      const source = readFileSync(join(ROOT, file), "utf8");
      if (!source.includes("defineSettings")) continue;
      for (const name of findSettingsDeclarations({ source })) {
        declarations.push({ key: `${packageNameOf(file)}#${name}`, file });
      }
    }
    // The scan must actually see the declarations.
    expect(declarations.length).toBeGreaterThan(10);

    const rendered = new Set<string>();
    for (const file of await scan(FRONTEND_PATTERNS)) {
      const source = readFileSync(join(ROOT, file), "utf8");
      if (!source.includes("SettingsForm") && !source.includes("SchemaForm")) continue;
      for (const key of findRenderedSettings({ source })) rendered.add(key);
    }

    const findings = auditSettingsForms({
      declarations,
      rendered,
      allowlist: NO_UI_BY_DESIGN,
    });
    expect(findings.map((finding) => finding.message)).toEqual([]);
  });

  test("settings search deep links land on the SettingsForm field they name", async () => {
    const anchors = new Set<string>();
    const rendered = new Set<string>();
    for (const file of await scan(FRONTEND_PATTERNS)) {
      const source = readFileSync(join(ROOT, file), "utf8");
      for (const anchor of findFieldAnchors({ source })) anchors.add(anchor);
      for (const key of findRenderedSettings({ source })) rendered.add(key);
    }

    // The field keys of every settings set a SettingsForm renders.
    const formKeys = new Set<string>();
    for (const file of await scan(DECLARATION_PATTERNS)) {
      if (!/-common\/src\//.test(file)) continue;
      const source = readFileSync(join(ROOT, file), "utf8");
      const names = findSettingsDeclarations({ source }).filter((name) =>
        rendered.has(`${packageNameOf(file)}#${name}`),
      );
      if (names.length === 0) continue;
      const module = (await import(join(ROOT, file))) as Record<string, unknown>;
      for (const name of names) {
        const { schema } = module[name] as { schema: { shape: Record<string, unknown> } };
        for (const key of Object.keys(schema.shape)) formKeys.add(key);
      }
    }
    expect(formKeys.size).toBeGreaterThan(5);

    // Every settings page descriptor's searchable fields.
    const fields: Array<{ where: string; id: string }> = [];
    for (const file of await scan(["core/*-common/src/settings.ts", "plugins/*-common/src/settings.ts"])) {
      const module = (await import(join(ROOT, file))) as Record<string, unknown>;
      for (const exported of Object.values(module)) {
        if (!isSettingsPage(exported)) continue;
        for (const section of exported.sections) {
          for (const { id } of section.fields ?? []) {
            fields.push({ where: `settings/${exported.id}/${section.id}`, id });
          }
        }
      }
    }
    expect(fields.length).toBeGreaterThan(10);

    const findings = auditFieldAnchors({ fields, anchors, formKeys });
    expect(findings.map((finding) => finding.message)).toEqual([]);
  });
});

interface SettingsPageLike {
  id: string;
  sections: Array<{ id: string; fields?: Array<{ id: string }> }>;
}

function isSettingsPage(value: unknown): value is SettingsPageLike {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { id?: unknown }).id === "string" &&
    typeof (value as { group?: unknown }).group === "string" &&
    Array.isArray((value as { sections?: unknown }).sections)
  );
}
