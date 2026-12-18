#!/usr/bin/env bun
/**
 * Disclosure guard (CI). Fails on a literal `aria-expanded`, a
 * `type="single"` Accordion without `collapsible`, an Accordion with a
 * `key`, and a clickable non-control (a `div`/`tr`/`span` with `onClick` and no
 * control role + keyboard handler, unless justified with `// clickable-ok:
 * <reason>`). Reports how many hand-written `aria-expanded` attributes remain.
 * See `check-disclosure.logic.ts`.
 *
 * Run: `bun run check:disclosure`.
 */

import path from "node:path";
import { Glob } from "bun";
import {
  auditDisclosure,
  type DisclosureViolation,
} from "./check-disclosure.logic.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const PATTERNS = ["core/*/src/**/*.tsx", "plugins/*/src/**/*.tsx"];

async function main(): Promise<void> {
  const failures: Array<{ file: string } & DisclosureViolation> = [];
  let handWritten = 0;
  for (const pattern of PATTERNS) {
    for await (const file of new Glob(pattern).scan(ROOT)) {
      if (/\.(?:test|stories)\.tsx$/.test(file)) continue;
      const report = auditDisclosure({
        fileName: file,
        sourceText: await Bun.file(path.join(ROOT, file)).text(),
      });
      handWritten += report.handWrittenAriaExpanded;
      for (const violation of report.violations) {
        failures.push({ file, ...violation });
      }
    }
  }
  if (failures.length > 0) {
    console.error(`check:disclosure found ${failures.length} problem(s):`);
    for (const failure of failures) {
      console.error(`  ${failure.file}:${failure.line}  ${failure.message}`);
    }
    process.exit(1);
  }
  console.log(
    `check:disclosure ok (${handWritten} hand-written aria-expanded attributes remain; migrate to useDisclosure when touching them)`,
  );
}

if (import.meta.main) {
  await main();
}
