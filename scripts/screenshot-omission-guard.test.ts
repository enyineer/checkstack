import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

/**
 * Guard for a bug class: a screenshot (or any captured image) that disappears
 * without a trace. The browser check once lost a step's screenshot on CI and
 * nothing said so, because the capture path swallowed errors
 * (`catch { return undefined; }`) and the budget loops skipped entries
 * (`continue`). The fix gave every drop a recorded reason; this guard keeps it
 * that way.
 *
 * How it works: it parses each file that decides whether a picture is kept and
 * inspects the named functions (the capture, selection and storage paths). In
 * those functions it requires that
 *   1. every `continue` / `break` is preceded, in the same block, by a call
 *      that records an omission (`omit(...)`, `omissions.set(...)`,
 *      `omitted.set(...)`) - a bare `if (x) continue;` has no block and fails;
 *   2. every `catch` clause either rethrows or records (an omission call, or
 *      a `{ kind: "failed" }` / `{ omitted: ... }` / `{ error }` result that
 *      the caller turns into an omission);
 *   3. every `return;` / `return undefined;` is preceded, in the same block,
 *      by a recording call.
 * A path that is not about dropping pictures (the settle helper, JSON parsing
 * elsewhere) is simply not listed. `findSilentDrops` is exported and tested
 * against fixtures, so the guard cannot rot into a no-op.
 */

export interface DropTarget {
  file: string;
  functions: string[];
}

export const DROP_TARGETS: DropTarget[] = [
  {
    file: "plugins/healthcheck-browser-backend/src/worker/capture.ts",
    functions: ["takeScreenshot", "shootFrame", "attemptShot"],
  },
  {
    file: "plugins/healthcheck-browser-backend/src/worker/select-screenshots.ts",
    functions: ["selectScreenshots"],
  },
  { file: "plugins/healthcheck-browser-backend/src/worker/main.ts", functions: ["capture"] },
  { file: "plugins/healthcheck-browser-backend/src/flow-collector.ts", functions: ["screenshotsToCapture"] },
  { file: "core/healthcheck-backend/src/run-capture.ts", functions: ["captureImages"] },
];

const RECORDER = /\b(?:omit|omissions\.set|omitted\.set)\(/;
const RECORDING_RESULT = /kind:\s*"failed"|\bomitted:|\{\s*error\b/;

function functionsNamed({
  sourceFile,
  names,
}: {
  sourceFile: ts.SourceFile;
  names: readonly string[];
}): Array<{ name: string; node: ts.Node }> {
  const found: Array<{ name: string; node: ts.Node }> = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name && names.includes(node.name.text)) {
      found.push({ name: node.name.text, node });
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      names.includes(node.name.text) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      found.push({ name: node.name.text, node });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/** Whether a statement list records an omission before position `index`. */
function recordsBefore({
  statements,
  index,
  sourceFile,
}: {
  statements: readonly ts.Statement[];
  index: number;
  sourceFile: ts.SourceFile;
}): boolean {
  return statements.slice(0, index).some((statement) => RECORDER.test(statement.getText(sourceFile)));
}

/** The violations of the three rules in the named functions of one source. */
export function findSilentDrops({
  source,
  functions,
}: {
  source: string;
  functions: readonly string[];
}): string[] {
  const sourceFile = ts.createSourceFile("subject.ts", source, ts.ScriptTarget.Latest, true);
  const violations: string[] = [];
  const where = (node: ts.Node): string =>
    `line ${sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1}`;

  const precededByRecorder = ({ node }: { node: ts.Node }): boolean => {
    const parent = node.parent;
    if (!ts.isBlock(parent) && !ts.isCaseClause(parent) && !ts.isDefaultClause(parent)) return false;
    const statements = parent.statements;
    return recordsBefore({ statements, index: statements.indexOf(node as ts.Statement), sourceFile });
  };

  for (const { name, node } of functionsNamed({ sourceFile, names: functions })) {
    const check = (child: ts.Node): void => {
      if (ts.isContinueStatement(child) || ts.isBreakStatement(child)) {
        // A `break` out of a `switch` case is control flow, not a drop.
        const inSwitch = ts.isCaseClause(child.parent) || ts.isDefaultClause(child.parent);
        if (!inSwitch && !precededByRecorder({ node: child })) {
          violations.push(`${name}: ${child.getText(sourceFile)} without recording an omission (${where(child)})`);
        }
      } else if (ts.isCatchClause(child)) {
        const text = child.block.getText(sourceFile);
        let rethrows = false;
        const find = (inner: ts.Node): void => {
          if (ts.isThrowStatement(inner)) rethrows = true;
          ts.forEachChild(inner, find);
        };
        find(child.block);
        if (!rethrows && !RECORDER.test(text) && !RECORDING_RESULT.test(text)) {
          violations.push(`${name}: catch swallows the error without recording an omission (${where(child)})`);
        }
      } else if (
        ts.isReturnStatement(child) &&
        (child.expression === undefined ||
          (ts.isIdentifier(child.expression) && child.expression.text === "undefined")) &&
        !precededByRecorder({ node: child })
      ) {
        violations.push(`${name}: bare return without recording an omission (${where(child)})`);
      }
      ts.forEachChild(child, check);
    };
    // Do not flag the function's own trailing-less `return;` inside nested helper closures differently: all count.
    ts.forEachChild(node, check);
  }
  return violations;
}

describe("findSilentDrops (the guard itself)", () => {
  const flag = (source: string) => findSilentDrops({ source, functions: ["subject"] });

  test("flags a swallowed screenshot error", () => {
    const found = flag("async function subject() { try { await shoot(); } catch { return undefined; } }");
    expect(found.some((message) => message.includes("catch swallows"))).toBe(true);
    expect(found.some((message) => message.includes("bare return"))).toBe(true);
    expect(flag("async function subject() { try { await shoot(); } catch { /* ignore */ } }")).toHaveLength(1);
  });

  test("flags a bare return and a continue that drop silently", () => {
    expect(flag("function subject() { return undefined; }")).toHaveLength(1);
    expect(flag("function subject() { return; }")).toHaveLength(1);
    expect(flag("function subject(xs) { for (const x of xs) { if (x) continue; use(x); } }")).toHaveLength(1);
    expect(flag("function subject(xs) { for (const x of xs) { if (x) { continue; } use(x); } }")).toHaveLength(1);
    expect(flag("function subject(xs) { for (const x of xs) { if (x) break; } }")).toHaveLength(1);
  });

  test("accepts drops that record a reason first", () => {
    const ok = [
      "function subject(xs) { for (const x of xs) { if (x) { omit({ x }); continue; } use(x); } }",
      "function subject(xs) { for (const x of xs) { if (x) { omitted.set(x, why); continue; } } }",
      "function subject() { omissions.set(id, why); return; }",
      "async function subject() { try { await shoot(); } catch (error) { return { kind: \"failed\", error }; } }",
      "async function subject() { try { await shoot(); } catch (error) { omit(error); } }",
      "async function subject() { try { await shoot(); } catch (error) { throw error; } }",
      "function subject() { return { omitted: { reason: 'too-large' } }; }",
    ];
    for (const source of ok) expect(flag(source)).toEqual([]);
  });

  test("only inspects the named functions", () => {
    expect(findSilentDrops({ source: "function other() { return; }", functions: ["subject"] })).toEqual([]);
  });
});

describe("screenshot and image drop paths", () => {
  const root = join(import.meta.dir, "..");

  for (const { file, functions } of DROP_TARGETS) {
    test(`${file} drops nothing without recording a reason`, () => {
      const source = readFileSync(join(root, file), "utf8");
      // The functions must exist, or the guard has silently stopped guarding.
      const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
      const found = functionsNamed({ sourceFile, names: functions }).map((entry) => entry.name);
      expect(found.toSorted()).toEqual([...functions].toSorted());
      expect(findSilentDrops({ source, functions })).toEqual([]);
    });
  }
});
