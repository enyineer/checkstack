import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import { findDanglingAriaRefs } from "./dangling-aria-refs.logic";

const ROOT = join(import.meta.dir, "..");

describe("findDanglingAriaRefs", () => {
  test("flags a literal reference nothing declares", () => {
    const source = '<SelectTrigger aria-labelledby={`${base}-engine-label`} />';
    expect(findDanglingAriaRefs({ source })).toEqual([
      { line: 1, attribute: "aria-labelledby", reference: "${base}-engine-label" },
    ]);
  });

  test("reads the UI kit's own prop names too", () => {
    const source = '<NumberInput ariaDescribedBy="missing" />';
    expect(findDanglingAriaRefs({ source })).toEqual([
      { line: 1, attribute: "ariaDescribedBy", reference: "missing" },
    ]);
  });

  test("accepts an id, a FormRow labelId and a FormRow errorId", () => {
    const source = [
      '<Label id={`${base}-a`} />',
      '<FormRow labelId={`${base}-b`} errorId="err" />',
      '<X aria-labelledby={`${base}-a ${base}-b`} aria-describedby="err" />',
    ].join("\n");
    expect(findDanglingAriaRefs({ source })).toEqual([]);
  });
});

describe("frontend aria references", () => {
  test("no literal aria-labelledby / aria-describedby points at a missing id", async () => {
    const findings: string[] = [];
    for (const pattern of ["core/*-frontend/src/**/*.tsx", "plugins/*-frontend/src/**/*.tsx", "core/ui/src/**/*.tsx"]) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(?:test|stories)\.tsx$/.test(file)) continue;
        for (const finding of findDanglingAriaRefs({ source: readFileSync(join(ROOT, file), "utf8") })) {
          findings.push(`${file}:${finding.line} ${finding.attribute} -> ${finding.reference}`);
        }
      }
    }
    expect([...new Set(findings)].toSorted()).toEqual([]);
  });
});
