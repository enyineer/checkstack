import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Guard: the status-page and embed PLATFORM packages name no contributing
 * plugin and keep no closed list of contributor vocabulary.
 *
 * Widgets are contributed by the plugins that own the data (incident,
 * maintenance, health checks, ...), so the platform must not special-case them:
 *
 * - `catalog.system` (and the catalog manage rule) is written in ONE place,
 *   `status-page-common/src/parent-resource.ts`, which the access inheritance,
 *   the audience sink and the edit-time gate all read;
 * - subscriber categories, widget binding kinds and mention types are declared
 *   by the widgets, never mapped in the platform (no closed enum, no
 *   `sourcePluginIdToCategory`, no `toDetailKind`);
 * - an alias namespace for widget ids lives in ONE declared list
 *   (`widget-namespaces.ts`), not in `idNamespace` call sites.
 */
const ROOT = path.join(import.meta.dir, "..");

const PLATFORM_GLOBS = [
  "core/status-page-backend/src/**/*.{ts,tsx}",
  "core/status-page-backend-api/src/**/*.{ts,tsx}",
  "core/status-page-frontend/src/**/*.{ts,tsx}",
  "core/status-page-common/src/**/*.{ts,tsx}",
  "core/embed-backend/src/**/*.{ts,tsx}",
  "core/embed-backend-api/src/**/*.{ts,tsx}",
  "core/embed-common/src/**/*.{ts,tsx}",
  "core/embed-frontend/src/**/*.{ts,tsx}",
];

/** Files that may name the catalog types, with why. */
const CATALOG_LITERAL_ALLOWED: Record<string, string> = {
  "core/status-page-common/src/parent-resource.ts":
    "the one declaration of the page's access parent",
  "core/status-page-common/src/widget-types.ts":
    "config schemas of the widgets the platform ships examples for (resource pickers)",
};

function sources(): Array<{ file: string; text: string }> {
  const out: Array<{ file: string; text: string }> = [];
  for (const pattern of PLATFORM_GLOBS) {
    for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
      if (/\.(test|it\.test)\.tsx?$/.test(file)) continue;
      out.push({ file, text: readFileSync(path.join(ROOT, file), "utf8") });
    }
  }
  return out;
}

/** Code with comments removed, so prose about "incident" never trips the scan. */
function stripComments({ text }: { text: string }): string {
  return text
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .replaceAll(/^\s*\/\/.*$/gm, "");
}

describe("guard: status-page and embed platforms name no contributor", () => {
  it("writes the catalog resource types only where declared", () => {
    const offenders = sources()
      .filter(({ file, text }) => {
        if (CATALOG_LITERAL_ALLOWED[file]) return false;
        return /["'`]catalog\.(system|group|environment)/.test(
          stripComments({ text }),
        );
      })
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  it("keeps no closed category, binding or mention mapping", () => {
    const banned = [
      /sourcePluginIdToCategory/,
      /SUBSCRIPTION_CATEGOR(Y|IES)\b/,
      /\btoDetailKind\b/,
      /SubscriptionCategorySchema\s*=\s*z\.enum/,
      /WidgetBindingKindSchema\s*=\s*z\.enum/,
    ];
    const offenders = sources().flatMap(({ file, text }) =>
      banned
        .filter((pattern) => pattern.test(stripComments({ text })))
        .map((pattern) => `${file}: ${pattern}`),
    );
    expect(offenders).toEqual([]);
  });

  it("does not special-case a plugin id as a quoted pair of domain ids", () => {
    // `incident` + `maintenance` quoted close together is the shape of the old
    // mention / category tables.
    const offenders = sources()
      .filter(
        ({ file }) =>
          file !== "core/status-page-common/src/widget-namespaces.ts",
      )
      .filter(({ text }) => {
        const code = stripComments({ text });
        return /"incident"[\s\S]{0,200}"maintenance"|"maintenance"[\s\S]{0,200}"incident"/.test(
          code,
        );
      })
      .map(({ file }) => file);
    // The public detail routes are the status page's own pages (kind -> route).
    expect(
      offenders.filter(
        (file) =>
          file !== "core/status-page-frontend/src/public-detail-href.ts" &&
          file !== "core/status-page-common/src/widget-types.ts" &&
          file !== "core/status-page-common/src/status-kind.ts",
      ),
    ).toEqual([]);
  });
});
