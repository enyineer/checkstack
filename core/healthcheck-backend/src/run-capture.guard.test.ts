import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Guard: a run capture (the request/response a collector saw, shown on the run
 * page) is built in ONE place, `postProcessCollectorResult`, which masks the
 * check's secrets first. Local runs, satellite results and "Test now" all go
 * through it. A second call site would be a capture path that can skip
 * masking: exactly the bug where satellite runs stored secrets a target
 * echoed back in clear.
 */

const ALLOWED = new Set(["collector-post-process.ts", "run-capture.ts"]);

function sources(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...sources(full));
    } else if (entry.endsWith(".ts") && !entry.endsWith(".test.ts")) {
      files.push(full);
    }
  }
  return files;
}

describe("run captures are built only on the masked path", () => {
  it("buildCollectorCapture is called only from collector-post-process.ts", () => {
    const root = import.meta.dir;
    const offenders = sources(root)
      .filter((file) => !ALLOWED.has(relative(root, file)))
      .filter((file) => readFileSync(file, "utf8").includes("buildCollectorCapture"))
      .map((file) => relative(root, file));
    expect(offenders).toEqual([]);
  });
});
