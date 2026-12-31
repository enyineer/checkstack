import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import ts from "typescript";

/**
 * Guard (GH-16): the list of jobs is read by people, so every job says what it
 * does, and no two of them say the same. The type makes `label` required; this
 * test reads the specs of the whole repo, because each plugin only knows its own.
 */

const ROOT = join(import.meta.dir, "..");

interface FoundJob {
  file: string;
  id: string;
  label: string;
}

function jobsIn({ file }: { file: string }): FoundJob[] {
  const source = readFileSync(join(ROOT, file), "utf8");
  if (!/\b(cron|intervalSeconds|staleAfterSeconds):/.test(source)) return [];
  const found: FoundJob[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      const values = new Map<string, string>();
      for (const property of node.properties) {
        if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) continue;
        const { initializer } = property;
        values.set(
          property.name.text,
          ts.isStringLiteralLike(initializer) ? initializer.text : initializer.getText(),
        );
      }
      const [id, label] = [values.get("id"), values.get("label")];
      const runs = ["cron", "intervalSeconds", "staleAfterSeconds"].some((key) => values.has(key));
      if (runs && id !== undefined && label !== undefined) found.push({ file, id, label });
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true));
  return found;
}

const jobs = ["core/*-backend/src/**/*.ts", "core/backend/src/**/*.ts", "plugins/*-backend/src/**/*.ts"]
  .flatMap((pattern) => [...new Glob(pattern).scanSync(ROOT)])
  .filter((file) => !/\.test\.ts$|fixture|core\/test-/.test(file))
  .flatMap((file) => jobsIn({ file }));

describe("the names of jobs", () => {
  test("the scan sees the jobs of the platform", () => {
    expect(jobs.length).toBeGreaterThan(55);
  });

  test("no two jobs have the same name", () => {
    const byLabel = Map.groupBy(jobs, (job) => job.label.toLowerCase());
    const shared = [...byLabel.values()]
      .filter((group) => group.length > 1)
      .map((group) => group.map((job) => `${job.file}: ${job.label}`));
    expect(shared).toEqual([]);
  });

  test("a name is a sentence, not an id", () => {
    const wrong = jobs.filter(
      ({ label }) => !/^[A-Z][^.]*\s[^.]*$/.test(label) || /[-_]\w+[-_]|^\w+-\w+$/.test(label),
    );
    expect(wrong).toEqual([]);
  });
});
