import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard (final UX critique L4): a health check's type and schedule have ONE
 * display form. The type chip said "Website or API" while the title and list
 * said "HTTP or HTTPS"; the editor said "every minute" while the list said
 * "Every 60s". Name a type with `checkTypeLabel` and a schedule with
 * `scheduleLabel` / `everyInterval` (healthcheck-common), never a strategy's
 * raw `displayName` or `${intervalSeconds}s`.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = [
  "core/healthcheck-frontend/src/**/*.{ts,tsx}",
  "core/healthcheck-common/src/**/*.ts",
  "core/catalog-frontend/src/**/*.{ts,tsx}",
];
const RAW_TYPE = /\bstrateg\w*\??\.displayName\b/;
const RAW_SCHEDULE = /\$\{[\w?.]*intervalSeconds\}\s*s\b/;
/** The resolver itself, the chip list it mirrors, and the wizard another change folds away. */
const ALLOWED = new Set([
  "core/healthcheck-common/src/check-type-label.ts",
  "core/healthcheck-frontend/src/components/editor/type-choices.logic.ts",
  "core/healthcheck-frontend/src/components/FirstCheckWizard.tsx",
]);

describe("health-check type and schedule names", () => {
  test("come from the shared resolvers", async () => {
    const offenders: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(test|stories)\.tsx?$/.test(file) || ALLOWED.has(file)) continue;
        readFileSync(join(ROOT, file), "utf8")
          .split("\n")
          .forEach((line, index) => {
            if (line.trim().startsWith("//") || line.trim().startsWith("*")) return;
            if (RAW_TYPE.test(line) || RAW_SCHEDULE.test(line)) offenders.push(`${file}:${index + 1}: ${line.trim()}`);
          });
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the guard catches the original renders", () => {
    expect(RAW_TYPE.test("return strategies.find((s) => s.id === id)?.displayName")).toBe(false);
    expect(RAW_TYPE.test("subtitle={strategy?.displayName ?? 'x'}")).toBe(true);
    expect(RAW_SCHEDULE.test("config.paused ? 'Paused' : `Every ${config.intervalSeconds}s`")).toBe(true);
    expect(RAW_SCHEDULE.test("value={`${item.intervalSeconds}s`}")).toBe(true);
  });
});
