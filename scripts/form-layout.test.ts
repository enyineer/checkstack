import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import { auditFormLayout } from "./check-form-layout.logic.ts";

/**
 * Guard: frontend forms are built from the shared kit so fields align by
 * construction (no raw `<label>`, no native `<datalist>`, no `h-*` on a
 * control, no hand-rolled grid / flex row of labelled controls). See
 * `docs/src/content/docs/frontend/forms.md` and the "Form layout" section of
 * `.claude/rules/code-style-guide.md`.
 *
 * Strict: the product has zero findings, so any finding fails.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = [
  "core/*-frontend/src/**/*.tsx",
  "core/frontend/src/**/*.tsx",
  "plugins/*/src/**/*.tsx",
  "core/ui/src/**/*.tsx",
];

/** The implementations the rule is built from. */
const IMPLEMENTATIONS = new Set([
  "core/ui/src/components/Label.tsx",
  "core/ui/src/components/FormRow.tsx",
]);

/**
 * TEMPORARY exclusion: migrated after WP9 merges. The browser check editor is
 * being built in another worktree; remove this entry (and fix its findings)
 * once that branch has merged.
 */
const TEMPORARY_EXCLUDED_PREFIXES = ["plugins/healthcheck-browser-frontend/"];

describe("frontend form layout", () => {
  test("no raw label, native datalist, control height override or hand-rolled form row", async () => {
    const findings: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(?:test|stories)\.tsx$/.test(file)) continue;
        if (IMPLEMENTATIONS.has(file)) continue;
        if (TEMPORARY_EXCLUDED_PREFIXES.some((prefix) => file.startsWith(prefix))) continue;
        for (const finding of auditFormLayout({ source: readFileSync(join(ROOT, file), "utf8") })) {
          findings.push(`${file}:${finding.line} ${finding.rule}`);
        }
      }
    }
    expect([...new Set(findings)].toSorted()).toEqual([]);
  });
});
