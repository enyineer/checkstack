/**
 * Builds the PR Checks report from the `needs` results of every gating job,
 * writes it to the job summary and keeps ONE report comment on the PR: the
 * fresh report is posted and then the previous comment is deleted, so the PR
 * shows only the latest result while the mention still notifies, and a failed
 * post never leaves the PR without a report.
 *
 * The number of consecutive failed runs is carried in a hidden marker inside
 * the comment, so the escalation note survives the delete-and-repost.
 *
 * Imported from `actions/github-script` in `.github/workflows/pr-checks.yml`:
 *   NEEDS       - `toJSON(needs)` of the report job
 *   ARTIFACTS   - directory holding one sub-directory per `*-output*` artifact
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const MAINTAINER = "@enyineer";
const MARKER = "<!-- pr-checks-report";
/** GitHub rejects a comment above 65536 characters; stay below it. */
const MAX_BODY_LENGTH = 65_000;
const MAX_LINE_LENGTH = 1000;
const STREAK_RE = /<!-- pr-checks-failures: (\d+) -->/;

/**
 * Report rows. `jobs` lists every job whose result decides the row. That
 * includes the jobs another one takes its scope or input from: when they fail,
 * it is skipped, and a skip alone counts as passing. `artifact` is the prefix of the uploaded output artifact(s).
 */
const CHECKS = [
  {
    label: "Workflow lint",
    jobs: ["workflows"],
    artifact: "workflows-output",
    fix: "Run `actionlint` and `zizmor .github` locally (`brew install actionlint zizmor`). Pin every action to a full commit SHA with the tag in a trailing comment, pass `${{ }}` values to scripts through `env:`, and give each job only the permissions it needs.",
  },
  {
    label: "Repository checks",
    jobs: ["checks"],
    artifact: "checks-output",
    fix: "Each failed guard is named in the output above. Run the same `bun run check:*` / `bun run generate:*:check` script locally; a `generate:*:check` failure is fixed by running the matching `generate:*` script and committing the result.",
  },
  {
    label: "Typecheck",
    jobs: ["typecheck"],
    artifact: "typecheck-output",
    fix: "Run `bun run typecheck` locally to reproduce these errors and fix every reported type error. Do not use `any` as an explicit type or `@ts-ignore` to suppress errors.",
  },
  {
    label: "Lint",
    jobs: ["lint"],
    artifact: "lint-output",
    fix: "Run `bun run lint` locally and fix every ESLint violation. For `checkstack/porcelain-visual-rules` errors, `bunx eslint <path>` shows each one with the token to use instead. Never add `eslint-disable` comments; fix the root cause.",
  },
  {
    label: "Deps",
    jobs: ["deps"],
    artifact: "deps-output",
    fix: "Run `bun run deps:fix` to align divergent ranges (then `bun install` and commit), or `bun run deps:check` to see the mismatches; the enforced set lives in `.syncpackrc.json`. For override drift run `bun run audit:overrides:check`.",
  },
  {
    label: "Test",
    jobs: ["scope", "test"],
    lane: "test",
    artifact: "test-output",
    fix: "Run `bun run test` locally (never a bare `bun test`) and fix the implementation so the failing assertions pass. Do not change test expectations unless the test itself is wrong.",
  },
  {
    label: "Storybook",
    jobs: ["scope", "storybook"],
    lane: "storybook",
    artifact: "storybook-output",
    fix: "Reproduce with `bun run playwright:install`, then in `core/ui`: `bun run storybook:build && bun run storybook:test` (`-- --filter=<story-id-part>` narrows it). A render error means the story throws; an accessibility violation names the axe rule.",
  },
  {
    label: "Integration",
    jobs: ["scope", "integration"],
    lane: "integration",
    artifact: "integration-output",
    fix: "Start Postgres and Redis with `docker compose -f docker-compose-dev.yml up -d postgres redis`, then run `CHECKSTACK_IT=1 bun test it.test`. Fix the implementation; do not weaken or skip the tests.",
  },
  {
    label: "Protocol integration",
    jobs: ["scope", "protocol_integration"],
    lane: "protocol_integration",
    artifact: "protocol-integration-output",
    fix: "Start the stack with `bun run it:up` (Docker; Keycloak and Jenkins need ~2 GB), then run `bun run test:it:protocols`. Fix the implementation; do not weaken or skip the tests. Tear down with `bun run it:down`.",
  },
  {
    label: "Kubernetes integration",
    jobs: ["scope", "kubernetes_integration"],
    lane: "kubernetes_integration",
    artifact: "kubernetes-integration-output",
    fix: "Start k3s with `docker compose -f docker-compose-it.yml --profile kubernetes up -d --wait k3s`, then run `CHECKSTACK_IT_KUBERNETES=1 bun run test:it:protocols plugins/healthcheck-kubernetes`. Fix the implementation; do not weaken or skip the tests. Tear down with `docker compose -f docker-compose-it.yml --profile kubernetes down -v`.",
  },
  {
    label: "Scaffold matrix",
    jobs: ["scope", "scaffold_matrix"],
    lane: "scaffold_matrix",
    artifact: "scaffold-output",
    fix: "Reproduce one scaffold with `CHECKSTACK_SCAFFOLD_MATRIX=1 CHECKSTACK_SCAFFOLD_ONLY=<id> bun test core/create-checkstack-plugin/src/scaffold-matrix.it.test.ts` (it publishes the tree to a throwaway registry first), or the monorepo lane with `CHECKSTACK_SCAFFOLD_MONOREPO=1 bun test core/create-checkstack-plugin/src/scaffold-monorepo.it.test.ts`. Fix the template, the tool or the package it uses; a newcomer sees the same failure.",
  },
  {
    label: "Browser image",
    jobs: ["scope", "browser_image"],
    lane: "browser_image",
    artifact: "browser-image-output",
    fix: "Build with `docker build -f Dockerfile.satellite.browser -t checkstack-satellite-browser:local .`, then run `CHECKSTACK_BROWSER_IMAGE_E2E=checkstack-satellite-browser:local bun --env-file=.env test core/e2e/satellite-browser-image.e2e.it.test.ts` (Docker and the dev Postgres must be running). The failure message carries the satellite's log tail.",
  },
  {
    label: "Security (deps)",
    jobs: ["security_deps"],
    artifact: "security-deps-output",
    fix: "Only findings with an upgrade path fail. Run `bun run audit:security` locally, then bump the affected direct dependency, or add a documented entry to `security/managed-overrides.json` plus matching `overrides`/`resolutions` in `package.json` (then `bun install` and `bun run audit:overrides:check`).",
  },
  {
    label: "Security (container)",
    jobs: ["security"],
    artifact: "security-output",
    fix: "Only fixable OS/container findings fail. Run `bun run audit:image` to reproduce, then bump the base image or the `apk add` set in the `Dockerfile`.",
  },
  {
    label: "E2E",
    jobs: ["scope", "e2e_matrix", "e2e_build", "e2e"],
    lane: "e2e",
    artifact: "e2e-output",
    fix: "Reproduce with `bun run --filter @checkstack/e2e test:e2e` (Docker must be running for the ephemeral Postgres). Read the failing assertions and the uploaded traces, then fix the implementation or selectors. Do not weaken or skip the tests.",
  },
];

/** @param {string} result */
const isOk = (result) => result === "success" || result === "skipped";

/**
 * @param {{ results: string[], lane?: string }} props - `lane`: the result of the
 *   job that does the work; without it every job of the row counts.
 */
function rowStatus({ results, lane }) {
  if (results.some((r) => !isOk(r))) return "fail";
  if ((lane ? [lane] : results).every((r) => r === "skipped")) return "skipped";
  return "pass";
}

const ICONS = {
  pass: "✅ Passed",
  fail: "❌ Failed",
  skipped: "⏭️ Skipped",
  reused: "✅ Passed before, nothing it tests has changed",
};

/**
 * Concatenate every `.txt` of every artifact directory whose name starts with
 * `prefix`, keeping the last 100 lines so the comment stays readable. Lines and
 * the whole excerpt are also cut by length: 100 lines of serialized output alone
 * can exceed what GitHub accepts.
 * @param {{ root: string, prefix: string, maxLength: number }} props
 */
function readOutput({ root, prefix, maxLength }) {
  try {
    const dirs = fs
      .readdirSync(root)
      .filter((d) => d.startsWith(prefix))
      .toSorted();
    const content = dirs
      .flatMap((d) =>
        fs
          .readdirSync(path.join(root, d))
          .filter((f) => f.endsWith(".txt"))
          .toSorted()
          .map((f) => fs.readFileSync(path.join(root, d, f), "utf8")),
      )
      .join("\n");
    if (!content) return "Output not available.";
    const lines = content.split("\n");
    const kept = [];
    let length = 0;
    for (const line of lines.slice(-100).toReversed()) {
      const short =
        line.length > MAX_LINE_LENGTH
          ? `${line.slice(0, MAX_LINE_LENGTH)}... (line cut)`
          : line;
      if (length + short.length + 1 > maxLength) break;
      kept.unshift(short);
      length += short.length + 1;
    }
    const dropped = lines.length - kept.length;
    if (dropped > 0) kept.unshift(`... (truncated ${dropped} lines)`);
    return kept.join("\n");
  } catch {
    return "Output not available.";
  }
}

/**
 * @param {{ needs: Record<string, { result: string, outputs?: Record<string, string> }>, artifactsDir: string, previousStreak: number }} props
 */
export function buildReport({ needs, artifactsDir, previousStreak }) {
  const reused = new Set((needs.scope?.outputs?.reused ?? "").split(" "));
  const rows = CHECKS.map((check) => {
    const resultOf = (/** @type {string} */ job) =>
      needs[job]?.result ?? "skipped";
    const status = rowStatus({
      results: check.jobs.map((job) => resultOf(job)),
      lane: check.lane && resultOf(check.lane),
    });
    return {
      ...check,
      status:
        status === "skipped" && check.lane && reused.has(check.lane)
          ? "reused"
          : status,
    };
  });
  const allPassed = rows.every((row) => row.status !== "fail");
  const streak = allPassed ? 0 : previousStreak + 1;
  const escalate = !allPassed && previousStreak >= 3;

  const table = [
    "| Check | Status |",
    "|-------|--------|",
    ...rows.map((row) => `| ${row.label} | ${ICONS[row.status]} |`),
  ];

  if (allPassed) {
    return {
      allPassed,
      body: [
        `${MARKER}: pass -->`,
        "## ✅ All PR Checks Passed",
        "",
        ...table,
        "",
        `${MAINTAINER} All quality checks have passed. This PR is ready for your review.`,
      ].join("\n"),
    };
  }

  const failed = rows.filter((row) => row.status === "fail");
  // Every failed check gets an equal share, after the table, hints and markup.
  const fixed = failed.reduce((sum, row) => sum + row.fix.length + 200, 2000);
  const maxLength = Math.floor((MAX_BODY_LENGTH - fixed) / failed.length);

  const sections = failed.map((row) =>
    [
      "<details>",
      `<summary>❌ ${row.label}</summary>`,
      "",
      "```",
      readOutput({ root: artifactsDir, prefix: row.artifact, maxLength }),
      "```",
      "",
      `**How to fix:** ${row.fix}`,
      "",
      "</details>",
    ].join("\n"),
  );

  return {
    allPassed,
    body: [
      `${MARKER}: fail -->`,
      `<!-- pr-checks-failures: ${streak} -->`,
      "## ❌ PR Checks Failed",
      "",
      escalate
        ? "> ⚠️ **Escalation**: the checks have failed 4 runs in a row. Manual intervention is required.\n"
        : "",
      ...table,
      "",
      ...sections,
      "",
      escalate
        ? `${MAINTAINER} The checks above keep failing on this PR. Manual intervention is required.`
        : `${MAINTAINER} The checks above failed on this PR. Please fix them before merging.`,
    ].join("\n"),
  };
}

/**
 * @param {{ github: object, context: object, core: object }} props - the actions/github-script globals
 */
export default async function report({ github, context, core }) {
  const needs = JSON.parse(process.env.NEEDS ?? "{}");
  const artifactsDir = process.env.ARTIFACTS ?? "/tmp/artifacts";
  const pr = context.payload.pull_request;
  // A fork PR's token is read-only: report through the job summary only.
  const canComment = pr.head.repo?.full_name === context.payload.repository.full_name;

  const issue = { owner: context.repo.owner, repo: context.repo.repo, issue_number: pr.number };
  const comments = canComment ? await github.paginate(github.rest.issues.listComments, issue) : [];
  const previous = comments.filter((c) => c.body?.includes(MARKER));
  const latest = previous.at(-1);
  const previousStreak = Number(latest?.body?.match(STREAK_RE)?.[1] ?? 0);

  const { allPassed, body } = buildReport({ needs, artifactsDir, previousStreak });
  await core.summary.addRaw(body).write();

  if (canComment) {
    await github.rest.issues.createComment({ ...issue, body });
    for (const comment of previous) {
      await github.rest.issues.deleteComment({
        owner: context.repo.owner,
        repo: context.repo.repo,
        comment_id: comment.id,
      });
    }
  }

  if (!allPassed) core.setFailed("One or more PR checks failed. See the report for details.");
}
