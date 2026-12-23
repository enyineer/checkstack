import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import { auditFormParts, type FormPartRule } from "./check-form-parts.logic.ts";

/**
 * Hand-written forms use the parts of the kit (see `check-form-parts.logic.ts`):
 * one way to say "Optional", one place for an icon, one way to report a
 * problem, one save bar.
 */
const ROOT = join(import.meta.dir, "..");

/**
 * Pages that another batch of the 1.0 review rewrites. The list only shrinks:
 * an entry that is clean fails, so nobody forgets to take it out.
 */
const PENDING: Readonly<Record<string, FormPartRule>> = {
  // W2-I: `useFormErrors` for the subscribe form (LATE-38).
  "core/status-page-frontend/src/pages/PublicStatusPage.tsx": "native-validation",
  // W2-J: Save moves into the bottom bar (X-9).
  "core/automation-frontend/src/pages/AutomationEditPage.tsx": "guard-without-bar",
};

describe("form parts", () => {
  test("no form draws a part of the kit by hand", () => {
    const findings: string[] = [];
    let files = 0;
    for (const pattern of ["core/*/src/**/*.tsx", "plugins/*/src/**/*.tsx"]) {
      for (const file of new Glob(pattern).scanSync(ROOT)) {
        if (/\.(?:test|stories)\.tsx$/.test(file)) continue;
        files++;
        const source = readFileSync(join(ROOT, file), "utf8");
        for (const rule of auditFormParts({ source })) findings.push(`${file}: ${rule}`);
      }
    }
    expect(files).toBeGreaterThan(500);
    const pending = Object.entries(PENDING).map(([file, rule]) => `${file}: ${rule}`);
    expect(findings.toSorted()).toEqual(pending.toSorted());
  });

  test("finds each part", () => {
    expect(auditFormParts({ source: '<FormRow label="Name (optional)" />' })).toEqual(["optional-word"]);
    expect(auditFormParts({ source: '<FormRow label="Name" hint="Optional. A name." />' })).toEqual(["optional-word"]);
    expect(auditFormParts({ source: "<Label htmlFor={id}>Reason (optional)</Label>" })).toEqual(["optional-word"]);
    expect(auditFormParts({ source: "<p>\n  Optional. Groups the list.\n</p>" })).toEqual(["optional-word"]);
    expect(auditFormParts({ source: '<Input value={a} className="pl-9 text-xs" />' })).toEqual(["hand-placed-icon"]);
    expect(auditFormParts({ source: "<form onSubmit={() => a > b}>" })).toEqual(["native-validation"]);
    expect(auditFormParts({ source: "const g = useUnsavedChangesGuard({ dirty });" })).toEqual(["guard-without-bar"]);
  });

  test("leaves the right ones alone", () => {
    expect(auditFormParts({ source: '<FormRow label="Name" optional hint="The optional filter sees the event." />' })).toEqual([]);
    expect(auditFormParts({ source: "<form noValidate onSubmit={save}>" })).toEqual([]);
    expect(auditFormParts({ source: "<form {...errors.formProps({ onSubmit: save })}>" })).toEqual([]);
    expect(auditFormParts({ source: "// <form> (optional)\n/* <form> */" })).toEqual([]);
    expect(auditFormParts({ source: '<Input leadingIcon={<Lock />} className="pr-8" />' })).toEqual([]);
  });
});

test("no control of the kit draws its own trigger box next to Select's (J-11)", () => {
  const own: string[] = [];
  for (const file of new Glob("core/ui/src/**/*.tsx").scanSync(ROOT)) {
    if (/\.(?:test|stories)\.tsx$/.test(file)) continue;
    const source = readFileSync(join(ROOT, file), "utf8");
    if (/"[^"\n]*(?:\bh-10\b[^"\n]*\bborder-input\b|\bborder-input\b[^"\n]*\bh-10\b)/.test(source)) own.push(file);
  }
  expect(own).toEqual([]);
});
