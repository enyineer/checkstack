import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: no page renders a raw system or health-check id as text where a
 * name exists. The health-check Runs list showed "System ID" and
 * "Configuration ID" columns (full UUIDs) and the run history was titled
 * "System: fca994c8-... - Configuration: 56a1c73e..." (final UX critique H2).
 * Name the system (catalog) and the check (it comes with the run); keep an id
 * only in a link target, a key or a query input.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = ["core/*-frontend/src/**/*.tsx", "plugins/*-frontend/src/**/*.tsx", "core/ui/src/**/*.tsx"];
const IDS = String.raw`(?:systemId|configurationId|configId)`;
/** A JSX text child: `>{run.systemId}`, `{run.configurationId.slice(0, 8)}...`. */
const CHILD = new RegExp(String.raw`(?:>|^\s*)\{\s*[\w?.]*\b${IDS}\b(?:\.slice\([^)]*\))?\s*\}(?!\s*[,)])`);
/** A visible string prop built from an id: `subtitle={\`System: ${systemId}\`}`. */
const TEMPLATE = new RegExp(String.raw`\b(?:title|subtitle|label|description|placeholder)=\{\`[^\`]*\$\{\s*[\w?.]*\b${IDS}\b`);

function offending(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.startsWith("//") || trimmed.startsWith("*")) return false;
  return CHILD.test(line) || TEMPLATE.test(line);
}

describe("no raw system or health-check id rendered as text", () => {
  test("frontends render names, not ids", async () => {
    const offenders: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(test|stories)\.tsx$/.test(file)) continue;
        const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
        lines.forEach((line, index) => {
          if (offending(line)) offenders.push(`${file}:${index + 1}: ${line.trim()}`);
        });
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the guard catches the original renders and leaves ids in inputs alone", () => {
    expect(offending("          cell: (run) => <span>{run.systemId}</span>,")).toBe(true);
    expect(offending("                  {run.systemId} / {run.configurationId.slice(0, 8)}...")).toBe(true);
    expect(offending("      subtitle={`System: ${systemId} • Configuration: ${configurationId?.slice(")).toBe(true);
    expect(offending("      { systemId },")).toBe(false);
    expect(offending("    resolveRoute(routes.detail, { systemId: run.systemId })")).toBe(false);
    expect(offending("  <Row key={run.systemId} />")).toBe(false);
  });
});
