import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Test containers must take their anonymous volumes with them. `docker rm -f`
 * leaves a Postgres container's data volume behind (about 50 MB per run), and
 * repeated local test runs filled the Docker disk. Use `docker rm -fv`.
 */
const SHELL_RM_WITHOUT_V = /\bdocker rm -f(?!v)\b/;
const ARGV_RM_WITHOUT_V = /["']rm["']\s*,\s*["']-f["']/;

export function findVolumeLeaks({ source }: { source: string }): number[] {
  return source
    .split("\n")
    .flatMap((line, index) =>
      SHELL_RM_WITHOUT_V.test(line) || ARGV_RM_WITHOUT_V.test(line) ? [index + 1] : [],
    );
}

describe("findVolumeLeaks", () => {
  test("flags rm -f without -v in shell and argv form, accepts -fv", () => {
    const source = [
      `docker rm -f "\${app}"`,
      `await docker("rm", "-f", APP);`,
      `docker(["rm", "-f", TARGET]);`,
      `docker rm -fv "\${app}"`,
      `await docker("rm", "-fv", APP);`,
    ].join("\n");
    expect(findVolumeLeaks({ source })).toEqual([1, 2, 3]);
  });
});

describe("test container cleanup", () => {
  test("no script or test removes a container without its anonymous volumes", async () => {
    const root = join(import.meta.dir, "..");
    const patterns = [
      "scripts/**/*.{ts,sh}",
      "core/*/src/**/*.ts",
      "core/e2e/**/*.ts",
      "plugins/*/src/**/*.ts",
      ".github/workflows/*.yml",
    ];
    const self = "scripts/docker-test-cleanup.test.ts";
    const findings: string[] = [];
    for (const pattern of patterns) {
      for await (const file of new Glob(pattern).scan({ cwd: root, dot: true })) {
        if (file === self || file.includes("node_modules") || file.includes("/generated/")) continue;
        const source = readFileSync(join(root, file), "utf8");
        for (const line of findVolumeLeaks({ source })) findings.push(`${file}:${line}`);
      }
    }
    expect(findings).toEqual([]);
  });
});
