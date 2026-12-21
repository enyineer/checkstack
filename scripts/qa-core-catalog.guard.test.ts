import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guards for two bug classes found in the pre-1.0 QA pass on the catalog,
 * dependency, status page, dashboard, Backstage and embed UI:
 *
 * 1. IMPACT / SEVERITY IS NOT HEALTH. A dependency's impact ("Critical") or an
 *    incident's severity says how much something matters, never how healthy a
 *    system is. Drawing it with a status glyph / badge / pill (green, amber,
 *    red) made a healthy upstream read as "Degraded". Impact and severity are
 *    neutral tags; a status glyph is for a real status only.
 * 2. NO PLACEHOLDER WORDS IN SAVE SUMMARIES. A create summary such as
 *    `Creates "untitled" ...` reads like a developer default. Speak of "a new
 *    system" until a name exists.
 *
 * Scope: the packages of this area. Comment lines are ignored.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = [
  "core/{catalog,dependency,status-page,dashboards,embed}-frontend/src/**/*.{ts,tsx}",
  "plugins/backstage-frontend/src/**/*.{ts,tsx}",
];
const SKIP = /\.(test|stories)\.tsx?$|\/generated\//;

export const IMPACT_AS_STATUS =
  /<(?:StatusBadge|StatusGlyph|StatusPill)\b[^>]*\b(?:impact|severity)\w*|\b(?:impactTypeStatusKind|impactToStatus|severityToStatusKind|severityToStatus)\b/;
export const PLACEHOLDER_NAME =
  /\|\|\s*["'`]untitled\b|["'`]untitled["'`]/i;

function isComment(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.startsWith("*") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/*")
  );
}

async function scan(pattern: RegExp): Promise<string[]> {
  const found: string[] = [];
  for (const glob of PATTERNS) {
    for await (const path of new Glob(glob).scan({ cwd: ROOT })) {
      if (SKIP.test(path)) continue;
      readFileSync(join(ROOT, path), "utf8")
        .split("\n")
        .forEach((line, index) => {
          if (!isComment(line) && pattern.test(line)) {
            found.push(`${path}:${index + 1}: ${line.trim()}`);
          }
        });
    }
  }
  return found;
}

describe("impact and severity are never drawn as health status", () => {
  test("the pattern flags status components fed by impact or severity", () => {
    expect(IMPACT_AS_STATUS.test('<StatusBadge status={impactToStatus(x)} />')).toBe(true);
    expect(IMPACT_AS_STATUS.test("<StatusGlyph impact={dep.impactType} />")).toBe(true);
    expect(IMPACT_AS_STATUS.test("<StatusBadge status={system.status} />")).toBe(false);
  });

  test("no source renders impact or severity with a status component", async () => {
    expect(await scan(IMPACT_AS_STATUS)).toEqual([]);
  });
});

describe("save summaries never quote a placeholder name", () => {
  test("the pattern flags an 'untitled' fallback", () => {
    expect(PLACEHOLDER_NAME.test('name.trim() || "untitled"')).toBe(true);
    expect(PLACEHOLDER_NAME.test("Creates a new system")).toBe(false);
  });

  test("no source falls back to an 'untitled' placeholder", async () => {
    expect(await scan(PLACEHOLDER_NAME)).toEqual([]);
  });
});
