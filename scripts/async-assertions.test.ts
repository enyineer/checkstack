import { describe, expect, test } from "bun:test";
import path from "node:path";
import { unawaitedAsyncAssertions } from "./async-assertions.logic";

const ROOT = path.resolve(import.meta.dir, "..");

describe("async assertions are awaited", () => {
  test("finds an assertion nobody waits for, and only that", () => {
    const source = [
      "expect(run()).rejects.toThrow();",
      "await expect(run()).rejects.toThrow();",
      "expect(run()).resolves.not.toBe(1);",
      "const later = expect(run()).rejects.toThrow();",
      "expect(value).toBe(1);",
    ].join("\n");
    expect(unawaitedAsyncAssertions({ file: "a.test.ts", source })).toEqual([
      "a.test.ts:1",
      "a.test.ts:3",
    ]);
  });

  test("no test in the repo leaves one un-awaited", async () => {
    const findings: string[] = [];
    const files = Bun.spawnSync(
      ["git", "ls-files", "-co", "--exclude-standard", "--", "*.test.ts", "*.test.tsx", "*.spec.ts"],
      { cwd: ROOT },
    );
    for (const file of files.stdout.toString().split("\n").filter(Boolean)) {
      const handle = Bun.file(path.join(ROOT, file));
      if (!(await handle.exists())) continue;
      const source = await handle.text();
      if (!/\.(rejects|resolves)\b/.test(source)) continue;
      findings.push(...unawaitedAsyncAssertions({ file, source }));
    }
    expect(findings).toEqual([]);
  });
});
