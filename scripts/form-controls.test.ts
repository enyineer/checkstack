import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { Glob } from "bun";
import { auditFormControls } from "./check-form-controls.logic.ts";

/**
 * Guard 2 (critic-3 section 5): no native `<select>` and no number input for a
 * time span in frontend code (catches GeneralSection, ProviderEditor, stream
 * settings). Use `Select` / `DurationInput` from `@checkstack/ui`, or
 * `SchemaForm` with `field.enum` / `field.duration`.
 *
 * Strict: the product has zero findings, so any finding fails.
 */

const ROOT = join(import.meta.dir, "..");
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
  test("no native select and no time-unit number input", async () => {
    const counts = await currentCounts();
    const findings = Object.entries(counts).flatMap(([file, rules]) =>
      Object.entries(rules).map(
        ([rule, count]) =>
          `${file}: ${count} ${rule} (use Select / DurationInput from @checkstack/ui, or SchemaForm with field.enum / field.duration)`,
      ),
    );
    expect(findings).toEqual([]);
  });
});
