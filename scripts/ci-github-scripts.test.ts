import { describe, expect, it } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import runReport, {
  buildReport,
} from "../.github/scripts/pr-checks-report.mjs";
import { execFileSync } from "node:child_process";
import {
  changesetPackages,
  gitReader,
  globToRegex,
  isVersionPackagesBranch,
  uncoveredPackages,
} from "../.github/scripts/changeset-coverage.mjs";

type Needs = Record<
  string,
  { result: string; outputs?: Record<string, string> }
>;
const report = { buildReport } as {
  buildReport: (props: {
    needs: Needs;
    artifactsDir: string;
    previousStreak: number;
  }) => { allPassed: boolean; body: string };
};
const coverage = { globToRegex, changesetPackages, isVersionPackagesBranch } as {
  globToRegex: (glob: string) => RegExp;
  changesetPackages: (content: string) => string[];
  isVersionPackagesBranch: (headRef: string | undefined) => boolean;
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
  "scope",
  "kubernetes_integration",
  "browser_image",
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

  it("says when a skipped lane counts because it passed before", () => {
    const needs = needsWith({ storybook: "skipped", integration: "skipped" });
    needs.scope = { result: "success", outputs: { reused: "storybook e2e" } };
    const { allPassed, body } = report.buildReport({
      needs,
      artifactsDir: emptyDir(),
      previousStreak: 0,
    });
    expect(allPassed).toBe(true);
    expect(body).toContain("| Storybook | ✅ Passed before");
    expect(body).toContain("| Integration | ⏭️ Skipped |");
    expect(body).toContain("| E2E | ✅ Passed |");
  });

  it("fails every lane's row when the job that decides about them failed", () => {
    const { allPassed, body } = report.buildReport({
      needs: needsWith({ scope: "failure", test: "skipped", e2e: "skipped" }),
      artifactsDir: emptyDir(),
      previousStreak: 0,
    });
    expect(allPassed).toBe(false);
    expect(body).toContain("| Test | ❌ Failed |");
    expect(body).toContain("| E2E | ❌ Failed |");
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

  it("fails a scoped row when the job that decides its scope did not succeed", () => {
    for (const result of ["failure", "cancelled"]) {
      const { allPassed, body } = report.buildReport({
        needs: needsWith({
          scope: result,
          kubernetes_integration: "skipped",
          browser_image: "skipped",
        }),
        artifactsDir: emptyDir(),
        previousStreak: 0,
      });
      expect(allPassed).toBe(false);
      expect(body).toContain("| Kubernetes integration | ❌ Failed |");
      expect(body).toContain("| Browser image | ❌ Failed |");
    }
  });

  it("reports on every job a gated job depends on", () => {
    const workflow = z
      .object({
        jobs: z.record(
          z.string(),
          z.object({ needs: z.union([z.string(), z.array(z.string())]).optional() }),
        ),
      })
      .parse(
        Bun.YAML.parse(
          readFileSync(
            path.join(import.meta.dir, "../.github/workflows/pr-checks.yml"),
            "utf8",
          ),
        ),
      );
    const needsOf = (job: string) => [workflow.jobs[job]?.needs ?? []].flat();
    const reported = new Set(needsOf("report"));
    const missing = [...reported].flatMap((job) =>
      needsOf(job).filter((dependency) => !reported.has(dependency)),
    );
    expect(missing).toEqual([]);
  });

  it("stays below GitHub's comment limit when every job fails with huge output, and keeps the end", () => {
    const dir = emptyDir();
    const allJobs = [...JOBS, "protocol_integration", "scaffold_matrix"];
    const artifacts = [
      "workflows", "checks", "typecheck", "lint", "deps", "test", "storybook", "integration",
      "protocol-integration", "kubernetes-integration", "scaffold", "browser-image", "security-deps", "security", "e2e",
    ].map((name) => `${name}-output`);
    for (const name of artifacts) {
      mkdirSync(path.join(dir, name));
      writeFileSync(
        path.join(dir, name, "out.txt"),
        `${Array.from({ length: 300 }, () => "x".repeat(5000)).join("\n")}\nlast line of ${name}`,
      );
    }
    const { body } = report.buildReport({
      needs: Object.fromEntries(allJobs.map((job) => [job, { result: "failure" }])),
      artifactsDir: dir,
      previousStreak: 9,
    });
    expect(body.length).toBeLessThanOrEqual(65_536);
    for (const name of artifacts) expect(body).toContain(`last line of ${name}`);
    expect(body).toContain("(line cut)");
  });

  it("posts the new report before it deletes the previous one", async () => {
    const calls: string[] = [];
    const run = runReport as (props: Record<string, unknown>) => Promise<void>;
    const saved = { needs: process.env["NEEDS"], artifacts: process.env["ARTIFACTS"] };
    process.env["NEEDS"] = JSON.stringify(needsWith());
    process.env["ARTIFACTS"] = emptyDir();
    try {
      await run({
        core: { summary: { addRaw: () => ({ write: async () => {} }) }, setFailed: () => {} },
        context: {
          repo: { owner: "o", repo: "r" },
          payload: {
            pull_request: { number: 1, head: { repo: { full_name: "o/r" } } },
            repository: { full_name: "o/r" },
          },
        },
        github: {
          paginate: async () => [{ id: 7, body: "<!-- pr-checks-report: pass -->" }],
          rest: {
            issues: {
              createComment: async () => calls.push("create"),
              deleteComment: async ({ comment_id }: { comment_id: number }) => calls.push(`delete ${comment_id}`),
            },
          },
        },
      });
    } finally {
      for (const [key, value] of [["NEEDS", saved.needs], ["ARTIFACTS", saved.artifacts]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
    expect(calls).toEqual(["create", "delete 7"]);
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
  it("exempts only the changesets Version Packages branch", () => {
    expect(coverage.isVersionPackagesBranch("changeset-release/main")).toBe(true);
    expect(coverage.isVersionPackagesBranch("feat/changeset-release")).toBe(false);
    expect(coverage.isVersionPackagesBranch("main")).toBe(false);
    expect(coverage.isVersionPackagesBranch(undefined)).toBe(false);
  });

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

describe("changeset coverage from git", () => {
  const findUncovered = uncoveredPackages as (props: {
    reader: unknown;
    base: string;
    head: string;
    configRef: string;
  }) => string[];
  const readGit = gitReader as (props: { cwd: string }) => unknown;

  /** A repo with `main`, then a PR branch on top; returns both SHAs. */
  function repoWith({
    pr,
    config,
  }: {
    pr: Record<string, string>;
    config?: object;
  }) {
    const cwd = mkdtempSync(path.join(tmpdir(), "coverage-"));
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
    const write = (file: string, content: string) => {
      mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
      writeFileSync(path.join(cwd, file), content);
    };
    git("init", "-q", "-b", "main");
    git("config", "user.email", "ci@example.com");
    git("config", "user.name", "ci");
    write("core/a/package.json", JSON.stringify({ name: "@x/a" }));
    write("core/b/package.json", JSON.stringify({ name: "@x/b" }));
    write("core/p/package.json", JSON.stringify({ name: "@x/p", private: true }));
    write(".changeset/README.md", "readme");
    if (config) write(".changeset/coverage-config.json", JSON.stringify(config));
    git("add", "-A");
    git("commit", "-q", "-m", "base");
    const base = git("rev-parse", "HEAD");
    for (const [file, content] of Object.entries(pr)) write(file, content);
    git("add", "-A");
    git("commit", "-q", "-m", "pr");
    return { reader: readGit({ cwd }), base, head: git("rev-parse", "HEAD") };
  }

  it("lists public packages changed without a changeset", () => {
    const { reader, base, head } = repoWith({
      pr: {
        "core/a/src/x.ts": "a",
        "core/b/src/x.ts": "b",
        "core/p/src/x.ts": "p",
        ".changeset/one.md": '---\n"@x/a": patch\n---\n\nFix.',
      },
    });
    expect(findUncovered({ reader, base, head, configRef: base })).toEqual(["@x/b"]);
  });

  it("honors ignored files from the base branch config only", () => {
    const { reader, base, head } = repoWith({
      config: { ignoredFiles: ["**/*.test.ts"], ignoredPackages: [] },
      pr: {
        "core/a/src/x.test.ts": "test only",
        // A PR cannot widen its own exemptions.
        ".changeset/coverage-config.json": JSON.stringify({ ignoredFiles: [], ignoredPackages: ["@x/b"] }),
        "core/b/src/x.ts": "b",
      },
    });
    expect(findUncovered({ reader, base, head, configRef: base })).toEqual(["@x/b"]);
  });
});
