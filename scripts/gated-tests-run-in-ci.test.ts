/**
 * Guard: every gated bun test runs in some CI job.
 *
 * A `describe.skipIf(...)` whose condition no CI job satisfies is skipped
 * everywhere and guards nothing. That happened to integration suites living in
 * plain `*.test.ts` files (the integration job only runs `bun test it.test`),
 * to network e2e suites behind an env var no workflow set, and to a test that
 * skipped whenever the checkout had no Git LFS objects. This test reads every
 * test file and every workflow and fails on a gate no CI step turns on. The
 * rules live in `gated-tests-run-in-ci.logic.ts`.
 *
 * There is no exemption list: a lane that cannot run in CI is not a test lane.
 */
import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { Glob, YAML } from "bun";
import {
  checkGatedTests,
  ciStepsOf,
  findTestGates,
  type CiStep,
} from "./gated-tests-run-in-ci.logic";

const ROOT = path.resolve(import.meta.dir, "..");

function testFiles(): { path: string; source: string }[] {
  const listed = spawnSync(
    "git",
    [
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      "*.test.ts",
      "*.test.tsx",
    ],
    { cwd: ROOT, encoding: "utf8" },
  ).stdout;
  return listed
    .split("\n")
    // A tracked file deleted in the working tree is still listed until the
    // deletion is committed.
    .filter(
      (file) =>
        file.length > 0 &&
        !file.includes("node_modules/") &&
        existsSync(path.join(ROOT, file)),
    )
    .map((file) => ({ path: file, source: readFileSync(path.join(ROOT, file), "utf8") }));
}

function workflowSteps(): CiStep[] {
  const steps: CiStep[] = [];
  for (const file of new Glob(".github/workflows/*.yml").scanSync({ cwd: ROOT, dot: true })) {
    const workflow: unknown = YAML.parse(readFileSync(path.join(ROOT, file), "utf8"));
    steps.push(...ciStepsOf({ workflowFile: file, workflow }));
  }
  return steps;
}

describe("gated tests run in CI", () => {
  const files = testFiles();
  const steps = workflowSteps();

  it("finds the test files and the gated suites", () => {
    expect(files.length).toBeGreaterThan(500);
    const gated = files.filter((file) => findTestGates({ source: file.source }).length > 0);
    expect(gated.length).toBeGreaterThan(50);
  });

  it("finds the integration and network e2e CI steps", () => {
    expect(steps.some((step) => step.env.CHECKSTACK_IT === "1" && step.testRuns.length > 0)).toBe(
      true,
    );
    expect(
      steps.some((step) => step.env.CHECKSTACK_E2E_NETWORK === "1" && step.testRuns.length > 0),
    ).toBe(true);
  });

  it("every gate is an env lane some CI step turns on for that file", () => {
    const violations = checkGatedTests({ files, steps }).map(
      (v) => `${v.file}:${v.line} ${v.message}`,
    );
    expect(violations).toEqual([]);
  });
});
