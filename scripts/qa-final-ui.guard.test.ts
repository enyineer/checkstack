import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guards for the final UI QA sweep.
 *
 * 1. Display code never forces a 24-hour or zero-padded clock. One screen must
 *    not mix 12h and 24h, so every shown time goes through the shared
 *    formatters (`formatTime`, `formatClockTime`, `formatWeekdayDateTime`,
 *    `formatZonedClock`). Only the part-extraction helper in `time-zone.ts`
 *    (which never displays its output) and the on-call date math may force
 *    `h23`.
 * 2. A dialog footer's cancel is `DialogCancel`, never a hand-made
 *    `<Button variant="outline">Cancel</Button>`.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"];
const SKIP =
  /\.(test|stories)\.tsx?$|\/generated\/|node_modules|core\/screenshots\/|core\/e2e\/|-backend\/|backend-api\/|core\/ui\/src\/formatting\/time-zone\.ts|core\/oncall-common\//;

function sourceFiles(): string[] {
  const files: string[] = [];
  for (const pattern of PATTERNS) {
    for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
      if (!SKIP.test(file)) files.push(file);
    }
  }
  return files;
}

export function forcedClockFormats({ source }: { source: string }): string[] {
  const hits: string[] = [];
  for (const [index, line] of source.split("\n").entries()) {
    if (/hour12:\s*false|hourCycle:\s*"h23"|hour:\s*"2-digit"/.test(line)) {
      hits.push(`${index + 1}: ${line.trim()}`);
    }
  }
  return hits;
}

export function handMadeDialogCancels({ source }: { source: string }): string[] {
  const hits: string[] = [];
  for (const match of source.matchAll(/<DialogFooter[^>]*>([\s\S]*?)<\/DialogFooter>/g)) {
    const body = match[1] ?? "";
    if (/<Button[^>]*variant="(?:outline|ghost)"[^>]*>\s*Cancel\s*<\/Button>/.test(body)) {
      hits.push(body.trim().slice(0, 80));
    }
  }
  return hits;
}

describe("final UI QA guards", () => {
  test("detects a forced 24h clock", () => {
    expect(forcedClockFormats({ source: "d.toLocaleTimeString(undefined, { hour12: false })" })).toHaveLength(1);
    expect(forcedClockFormats({ source: "formatTime(d)" })).toHaveLength(0);
  });

  test("detects a hand-made dialog cancel", () => {
    expect(
      handMadeDialogCancels({
        source: '<DialogFooter><Button variant="outline" onClick={x}>Cancel</Button></DialogFooter>',
      }),
    ).toHaveLength(1);
    expect(handMadeDialogCancels({ source: "<DialogFooter><DialogCancel /></DialogFooter>" })).toHaveLength(0);
  });

  test("no display code forces a 24h or zero-padded clock", () => {
    const offenders = sourceFiles().flatMap((file) =>
      forcedClockFormats({ source: readFileSync(join(ROOT, file), "utf8") }).map((hit) => `${file}:${hit}`),
    );
    expect(offenders).toEqual([]);
  });

  test("dialog footers use DialogCancel", () => {
    const offenders = sourceFiles()
      .filter((file) => !file.startsWith("core/ui/"))
      .flatMap((file) =>
        handMadeDialogCancels({ source: readFileSync(join(ROOT, file), "utf8") }).map((hit) => `${file}: ${hit}`),
      );
    expect(offenders).toEqual([]);
  });
});
