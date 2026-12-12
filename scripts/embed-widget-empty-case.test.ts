import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { Glob } from "bun";

/**
 * An embed widget that resolves data for the linked systems must prove what it
 * returns when NO system is linked (or the systems define nothing): an empty
 * payload, so hosts render the widget's empty state. The SLO budget widget once
 * answered "100% error budget remaining" for systems with no objective, a false
 * all-clear on the Backstage entity page. Every such widget's sibling test must
 * exercise `systemIds: []`.
 */
const ROOT = path.resolve(import.meta.dir, "..");

const widgetSources = (): string[] =>
  [
    ...new Glob("{core,plugins}/*/src/**/*.ts").scanSync({ cwd: ROOT }),
  ].filter((file) => {
    if (file.endsWith(".test.ts") || file.endsWith(".d.ts")) return false;
    const source = readFileSync(path.join(ROOT, file), "utf8");
    return source.includes("defineEmbedWidget(") && source.includes("context.systemIds");
  });

describe("embed widgets test their no-linked-system case", () => {
  it("finds the widget sources", () => {
    expect(widgetSources().length).toBeGreaterThan(3);
  });

  it("every widget reading context.systemIds has a sibling test covering systemIds: []", () => {
    const missing = widgetSources().filter((file) => {
      const testFile = path.join(ROOT, file.replace(/\.ts$/, ".test.ts"));
      return !existsSync(testFile) || !readFileSync(testFile, "utf8").includes("systemIds: []");
    });
    expect(missing).toEqual([]);
  });
});
