import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * A registry timeout while `docker compose up` pulled an image failed the
 * Protocol integration job before any test ran. Every compose `up` in CI must
 * follow `scripts/compose-pull-retry.sh` in the same step, so a flaky pull is
 * retried instead of failing the job.
 */
export function findUnretriedComposeUps({ source }: { source: string }): number[] {
  const lines = source.split("\n");
  const findings: number[] = [];
  lines.forEach((line, index) => {
    if (!/docker compose\b.*\bup\b/.test(line)) return;
    // Look back to the start of this step for the retrying pull.
    for (let i = index; i >= 0; i -= 1) {
      if (/compose-pull-retry\.sh/.test(lines[i] ?? "")) return;
      if (/^\s*- (name|uses|run):/.test(lines[i] ?? "") && i !== index) {
        // A step boundary: also accept a dedicated pull step right before it.
        const previous = lines.slice(Math.max(0, i - 4), i).join("\n");
        if (/compose-pull-retry\.sh/.test(previous)) return;
        break;
      }
    }
    findings.push(index + 1);
  });
  return findings;
}

describe("findUnretriedComposeUps", () => {
  test("flags a compose up without a retrying pull, accepts one in or right before the step", () => {
    const bad = ["      - name: Start", "        run: docker compose -f x.yml up -d"].join("\n");
    const inStep = [
      "      - name: Start",
      "        run: |",
      "          scripts/compose-pull-retry.sh -f x.yml",
      "          docker compose -f x.yml up -d",
    ].join("\n");
    const ownStep = [
      "      - name: Pull",
      "        run: scripts/compose-pull-retry.sh -f x.yml",
      "",
      "      - name: Start",
      "        run: docker compose -f x.yml up -d",
    ].join("\n");
    expect(findUnretriedComposeUps({ source: bad })).toEqual([2]);
    expect(findUnretriedComposeUps({ source: inStep })).toEqual([]);
    expect(findUnretriedComposeUps({ source: ownStep })).toEqual([]);
  });
});

describe("CI compose stacks", () => {
  test("every docker compose up pulls its images with retries first", async () => {
    const root = join(import.meta.dir, "..");
    const findings: string[] = [];
    for await (const file of new Glob(".github/workflows/*.yml").scan({ cwd: root, dot: true })) {
      const source = readFileSync(join(root, file), "utf8");
      for (const line of findUnretriedComposeUps({ source })) findings.push(`${file}:${line}`);
    }
    expect(findings).toEqual([]);
  });
});
