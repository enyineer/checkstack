import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import { findValidationToasts } from "./check-validation-toasts.logic.ts";

/**
 * Guard: no form reports a validation problem only in a toast. Show it inline
 * with `FormError` under the field (and `aria-invalid` on the input), revealed
 * on the first submit; keep toasts for the outcome of an action. There is no
 * baseline: every such toast in the tree was converted when the guard landed.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = ["core/*-frontend/src/**/*.tsx", "plugins/*/src/**/*.tsx", "core/ui/src/**/*.tsx"];

describe("frontend validation feedback", () => {
  test("no validation message is raised as a toast", async () => {
    const offenders: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(?:test|stories)\.tsx$/.test(file)) continue;
        for (const message of findValidationToasts({
          source: readFileSync(join(ROOT, file), "utf8"),
        })) {
          offenders.push(`${file}: toast "${message}" (show it inline with FormError)`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
