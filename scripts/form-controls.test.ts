import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { Glob } from "bun";
import { auditFormControls } from "./check-form-controls.logic.ts";

/**
 * Guard 2 (critic-3 section 5): no native `<select>` and no number input for a
 * time span in frontend code (catches GeneralSection, ProviderEditor, stream
 * settings). Use `Select` / `DurationInput` from `@checkstack/ui`, or
 * `SchemaForm` with `field.enum` / `field.duration`.
 *
 * Ratchet: the per-file counts that existed when the guard landed are recorded
 * in `fixtures/form-controls-baseline.json`. A count may only go DOWN, and a
 * lowered count must be re-recorded (`UPDATE_FORM_CONTROLS_BASELINE=1 bun run
 * test scripts/form-controls.test.ts`) so the ratchet keeps the gain.
 */

const ROOT = join(import.meta.dir, "..");
const BASELINE_FILE = join(import.meta.dir, "fixtures", "form-controls-baseline.json");
const PATTERNS = [
  "core/*-frontend/src/**/*.tsx",
  "plugins/*/src/**/*.tsx",
  "core/ui/src/**/*.tsx",
];

type Counts = Record<string, Record<string, number>>;

async function currentCounts(): Promise<Counts> {
  const counts: Counts = {};
  for (const pattern of PATTERNS) {
    for await (const file of new Glob(pattern).scan(ROOT)) {
      if (/\.(?:test|stories)\.tsx$/.test(file)) continue;
      // The duration control itself.
      if (file.endsWith("core/ui/src/components/DurationInput.tsx")) continue;
      const found = auditFormControls({
        source: readFileSync(join(ROOT, file), "utf8"),
      });
      const nonZero = Object.fromEntries(
        Object.entries(found).filter(([, count]) => count > 0),
      );
      if (Object.keys(nonZero).length > 0) {
        counts[relative(ROOT, join(ROOT, file))] = nonZero;
      }
    }
  }
  return Object.fromEntries(
    Object.entries(counts).toSorted(([a], [b]) => a.localeCompare(b)),
  );
}

describe("frontend form controls", () => {
  test("no new native select or time-unit number input (ratchet)", async () => {
    const counts = await currentCounts();
    if (process.env.UPDATE_FORM_CONTROLS_BASELINE === "1") {
      writeFileSync(BASELINE_FILE, `${JSON.stringify(counts, null, 2)}\n`);
    }
    const baseline: Counts = existsSync(BASELINE_FILE)
      ? (JSON.parse(readFileSync(BASELINE_FILE, "utf8")) as Counts)
      : {};
    const drift: string[] = [];
    const files = new Set([...Object.keys(counts), ...Object.keys(baseline)]);
    for (const file of files) {
      const rules = new Set([
        ...Object.keys(counts[file] ?? {}),
        ...Object.keys(baseline[file] ?? {}),
      ]);
      for (const rule of rules) {
        const now = counts[file]?.[rule] ?? 0;
        const recorded = baseline[file]?.[rule] ?? 0;
        if (now > recorded) {
          drift.push(`${file}: ${now - recorded} new ${rule} (use Select / DurationInput from @checkstack/ui)`);
        } else if (now < recorded) {
          drift.push(`${file}: ${rule} went from ${recorded} to ${now}; re-record the baseline to keep the gain`);
        }
      }
    }
    expect(drift).toEqual([]);
  });
});
