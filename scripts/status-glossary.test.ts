/**
 * Guard (UX critic M1): a system or check status reads with ONE set of words
 * everywhere: `STATUS_WORD` from `@checkstack/common` (Up, Degraded, Down,
 * Maintenance, No data, Paused). "Healthy" next to one glyph and "Up" next to
 * the same glyph on another page read as two different states.
 *
 * Two checks:
 * - the label maps that name status values in filters and pickers are built
 *   from `STATUS_WORD`;
 * - no frontend outside the health-check plugins (which own their run-verdict
 *   vocabulary) hard-codes an "All systems healthy" headline or a "Healthy" /
 *   "Unhealthy" status label.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { STATUS_WORD } from "../core/common/src/status";
import { HEALTH_LABELS } from "../core/catalog-frontend/src/components/browse/catalogFacets.logic";
import { HEALTH_STATUS_LABELS } from "../core/automation-frontend/src/editor/select-options";

const ROOT = path.resolve(import.meta.dir, "..");

function listSources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "generated") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) listSources(full, out);
    else if (/\.tsx?$/.test(entry) && !entry.includes(".test.")) out.push(full);
  }
  return out;
}

/** Frontends whose status words are checked (health-check UIs own run verdicts). */
const frontendSources = readdirSync(path.join(ROOT, "core"))
  .filter((name) => name.endsWith("-frontend") && !name.startsWith("healthcheck"))
  .flatMap((name) => {
    const dir = path.join(ROOT, "core", name, "src");
    try {
      return statSync(dir).isDirectory() ? listSources(dir) : [];
    } catch {
      return [];
    }
  });

const FORBIDDEN: ReadonlyArray<{ pattern: RegExp; use: string }> = [
  { pattern: /All systems healthy/, use: "All systems up" },
  { pattern: /label:\s*"(Healthy|Unhealthy)"/, use: "STATUS_WORD.up / STATUS_WORD.down" },
  { pattern: /<span>healthy<\/span>|\} healthy`/, use: "STATUS_WORD.up for the count of up systems" },
];

describe("status glossary", () => {
  it("builds the status filter and picker labels from STATUS_WORD", () => {
    expect(Object.values(HEALTH_LABELS)).toEqual([
      STATUS_WORD.up,
      STATUS_WORD.degraded,
      STATUS_WORD.down,
      STATUS_WORD.nodata,
    ]);
    expect(Object.values(HEALTH_STATUS_LABELS).map((option) => option.label)).toEqual([
      STATUS_WORD.up,
      STATUS_WORD.degraded,
      STATUS_WORD.down,
    ]);
  });

  it("hard-codes no second status vocabulary outside the health-check UIs", () => {
    const offenders = frontendSources.flatMap((file) => {
      const source = readFileSync(file, "utf8");
      return FORBIDDEN.filter(({ pattern }) => pattern.test(source)).map(
        ({ use }) => `${path.relative(ROOT, file)}: use ${use}`,
      );
    });
    expect(offenders).toEqual([]);
  });
});
