import { describe, expect, it } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  buildReport,
} from "../.github/scripts/pr-checks-report.mjs";
import {
  changesetPackages,
  globToRegex,
} from "../.github/scripts/changeset-coverage.mjs";

type Needs = Record<string, { result: string }>;
const report = { buildReport } as {
  buildReport: (props: {
    needs: Needs;
    artifactsDir: string;
    previousStreak: number;
  }) => { allPassed: boolean; body: string };
};
const coverage = { globToRegex, changesetPackages } as {
  globToRegex: (glob: string) => RegExp;
  changesetPackages: (content: string) => string[];
};

const JOBS = [
  "workflows",
  "checks",
  "typecheck",
  "lint",
  "deps",
  "test",
  "storybook",
  "integration",
  "security_deps",
  "security",
  "e2e_matrix",
  "e2e_build",
  "e2e",
];

const needsWith = (overrides: Record<string, string> = {}): Needs =>
  Object.fromEntries(
    JOBS.map((job) => [job, { result: overrides[job] ?? "success" }]),
  );

const emptyDir = () => mkdtempSync(path.join(tmpdir(), "pr-report-"));

describe("pr-checks report", () => {
  it("passes and resets the failure streak when every job succeeds", () => {
    const { allPassed, body } = report.buildReport({
      needs: needsWith(),
      artifactsDir: emptyDir(),
      previousStreak: 5,
    });
    expect(allPassed).toBe(true);
    expect(body).toContain("<!-- pr-checks-report: pass -->");
    expect(body).not.toContain("pr-checks-failures");
  });

  it("fails a row and includes that job's output and fix hint", () => {
    const dir = emptyDir();
    mkdirSync(path.join(dir, "lint-output"));
    writeFileSync(
      path.join(dir, "lint-output", "lint-output.txt"),
      "src/a.ts: no-unused-vars",
    );
    const { allPassed, body } = report.buildReport({
      needs: needsWith({ lint: "failure" }),
      artifactsDir: dir,
      previousStreak: 0,
    });
    expect(allPassed).toBe(false);
    expect(body).toContain("| Lint | ❌ Failed |");
    expect(body).toContain("src/a.ts: no-unused-vars");
    expect(body).toContain("<!-- pr-checks-failures: 1 -->");
    expect(body).not.toContain("Escalation");
  });

  it("reads security-output without picking up security-deps-output", () => {
    const dir = emptyDir();
    for (const name of ["security-output", "security-deps-output"]) {
      mkdirSync(path.join(dir, name));
      writeFileSync(path.join(dir, name, `${name}.txt`), `from ${name}`);
    }
    const { body } = report.buildReport({
      needs: needsWith({ security: "failure" }),
      artifactsDir: dir,
      previousStreak: 0,
    });
    expect(body).toContain("from security-output");
    expect(body).not.toContain("from security-deps-output");
  });

  it("concatenates every e2e shard's output", () => {
    const dir = emptyDir();
    for (const shard of [1, 2]) {
      mkdirSync(path.join(dir, `e2e-output-${shard}`));
      writeFileSync(
        path.join(dir, `e2e-output-${shard}`, `e2e-output-${shard}.txt`),
        `shard ${shard} failed`,
      );
    }
    const { body } = report.buildReport({
      needs: needsWith({ e2e: "failure" }),
      artifactsDir: dir,
      previousStreak: 0,
    });
    expect(body).toContain("shard 1 failed");
    expect(body).toContain("shard 2 failed");
  });

  it("fails the E2E row when the build job fails and the shards are skipped", () => {
    const { allPassed, body } = report.buildReport({
      needs: needsWith({ e2e_build: "failure", e2e: "skipped" }),
      artifactsDir: emptyDir(),
      previousStreak: 0,
    });
    expect(allPassed).toBe(false);
    expect(body).toContain("| E2E | ❌ Failed |");
  });

  it("fails when the dependency gate fails and the installing jobs are skipped", () => {
    const skipped = Object.fromEntries(
      JOBS.filter((job) => job !== "security" && job !== "e2e_matrix").map(
        (job) => [job, "skipped"],
      ),
    );
    const { allPassed, body } = report.buildReport({
      needs: needsWith({ ...skipped, security_deps: "failure" }),
      artifactsDir: emptyDir(),
      previousStreak: 0,
    });
    expect(allPassed).toBe(false);
    expect(body).toContain("| Security (deps) | ❌ Failed |");
    expect(body).toContain("| Lint | ⏭️ Skipped |");
  });

  it("treats a cancelled job as a failure", () => {
    const { allPassed } = report.buildReport({
      needs: needsWith({ test: "cancelled" }),
      artifactsDir: emptyDir(),
      previousStreak: 0,
    });
    expect(allPassed).toBe(false);
  });

  it("escalates on the fourth consecutive failure", () => {
    const { body } = report.buildReport({
      needs: needsWith({ test: "failure" }),
      artifactsDir: emptyDir(),
      previousStreak: 3,
    });
    expect(body).toContain("<!-- pr-checks-failures: 4 -->");
    expect(body).toContain("Escalation");
  });
});

describe("changeset coverage helpers", () => {
  it("matches single-segment and recursive globs", () => {
    expect(coverage.globToRegex("*.md").test("README.md")).toBe(true);
    expect(coverage.globToRegex("*.md").test("docs/a.md")).toBe(false);
    expect(coverage.globToRegex("**/*.test.ts").test("src/a/b.test.ts")).toBe(
      true,
    );
  });

  it("reads package names from changeset frontmatter only", () => {
    const content = [
      "---",
      '"@checkstack/ui": patch',
      '"@checkstack/catalog-common": major',
      "---",
      "",
      '"@checkstack/not-frontmatter": minor',
    ].join("\n");
    expect(coverage.changesetPackages(content)).toEqual([
      "@checkstack/ui",
      "@checkstack/catalog-common",
    ]);
  });

  it("returns nothing for a file without frontmatter", () => {
    expect(coverage.changesetPackages("just text")).toEqual([]);
  });
});
