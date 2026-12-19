import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { Glob } from "bun";

/**
 * An e2e step that clicks a dialog's submit button and navigates on the very
 * next line can abort the create request mid-flight (the status-page event
 * rendering spec lost its maintenance window this way). Wait for the dialog to
 * close (or for a success signal) before `page.goto`.
 */
const ROOT = path.resolve(import.meta.dir, "..");
const SUBMIT = /^\s*await\s+dialog\.getByRole\("button"[^\n]*\)\.click\(\);\s*$/;
const GOTO = /^\s*await\s+page\.goto\(/;

export function findGotoAfterDialogSubmit({ source }: { source: string }): number[] {
  const lines = source.split("\n");
  const hits: number[] = [];
  for (let index = 0; index < lines.length - 1; index++) {
    if (SUBMIT.test(lines[index] ?? "")) {
      let next = index + 1;
      while (next < lines.length && /^\s*(\/\/.*)?$/.test(lines[next] ?? "")) next++;
      if (GOTO.test(lines[next] ?? "")) hits.push(index + 1);
    }
  }
  return hits;
}

describe("e2e specs never navigate straight after a dialog submit", () => {
  it("detects the pattern", () => {
    const bad = 'await dialog.getByRole("button", { name: "Save" }).click();\nawait page.goto("/x");';
    const good = 'await dialog.getByRole("button", { name: "Save" }).click();\nawait expect(dialog).toBeHidden();\nawait page.goto("/x");';
    expect(findGotoAfterDialogSubmit({ source: bad })).toEqual([1]);
    expect(findGotoAfterDialogSubmit({ source: good })).toEqual([]);
  });

  it("no spec has it", () => {
    const offenders = [...new Glob("core/e2e/{tests,manual}/**/*.ts").scanSync({ cwd: ROOT })].flatMap(
      (file) =>
        findGotoAfterDialogSubmit({ source: readFileSync(path.join(ROOT, file), "utf8") }).map(
          (line) => `${file}:${line}`,
        ),
    );
    expect(offenders).toEqual([]);
  });
});
