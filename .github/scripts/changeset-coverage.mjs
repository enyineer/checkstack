/**
 * Changeset coverage: every PUBLIC workspace package with a code change in the
 * PR must be named in some changeset. Informational: posts (or updates) one
 * comment listing the uncovered packages and deletes it once all are covered.
 *
 * Source data is read from the local git checkout of the PR (JSON config and
 * changeset frontmatter are data, never executed). Reading it through the
 * REST API cost one call per touched package and per changeset file (700+ on a
 * large PR), which exhausted the repository's hourly API budget for every
 * other job. Only the comment uses the API now. Files ignored per package come
 * from `.changeset/coverage-config.json` on the BASE branch, so a PR cannot
 * widen its own exemptions.
 *
 * Imported from `actions/github-script` in `.github/workflows/pr-checks.yml`.
 */
import { execFileSync } from "node:child_process";
import process from "node:process";

const MARKER = "<!-- changeset-coverage -->";

/** @param {string} glob */
export function globToRegex(glob) {
  const re = glob
    .replaceAll(".", String.raw`\.`)
    .replaceAll("**", "{{GLOBSTAR}}")
    .replaceAll("*", "[^/]*")
    .replaceAll("{{GLOBSTAR}}", ".*");
  return new RegExp(`^${re}$`);
}

/**
 * Package names listed in a changeset's frontmatter.
 * @param {string} content
 */
export function changesetPackages(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return [];
  return match[1]
    .split("\n")
    .map((line) => line.match(/^"([^"]+)":\s*(patch|minor|major)/)?.[1])
    .filter((name) => name !== undefined);
}

/**
 * Reads a repository through the `git` CLI (no shell, so refs are never
 * interpreted). `cwd` must hold the full history of both refs.
 * @param {{ cwd: string }} props
 */
export function gitReader({ cwd }) {
  const git = (/** @type {string[]} */ args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      // stderr is kept on the error, not printed: a missing path is expected.
      stdio: ["ignore", "pipe", "pipe"],
    });
  return {
    /** @param {{ ref: string, path: string }} props */
    readFile({ ref, path }) {
      try {
        return git(["show", `${ref}:${path}`]);
      } catch {
        return null;
      }
    },
    /** File names directly inside `path` at `ref`. @param {{ ref: string, path: string }} props */
    listFiles({ ref, path }) {
      try {
        return git(["ls-tree", "--name-only", ref, `${path}/`])
          .split("\n")
          .filter(Boolean)
          .map((entry) => entry.slice(path.length + 1));
      } catch {
        return [];
      }
    },
    /** Files changed between the merge base of `base` and `head`, and `head`. @param {{ base: string, head: string }} props */
    changedFiles({ base, head }) {
      return git(["diff", "--name-only", `${base}...${head}`]).split("\n").filter(Boolean);
    },
  };
}

/**
 * The public packages with a non-ignored code change that no changeset names.
 * @param {{
 *   reader: ReturnType<typeof gitReader>,
 *   base: string,
 *   head: string,
 *   configRef: string,
 *   warn?: (message: string) => void,
 * }} props
 * @returns {string[]}
 */
export function uncoveredPackages({ reader, base, head, configRef, warn = () => {} }) {
  // 1. Coverage config from the base branch (trusted).
  let config = { ignoredFiles: [], ignoredPackages: [] };
  const configText = reader.readFile({ ref: configRef, path: ".changeset/coverage-config.json" });
  if (configText) {
    try {
      config = { ...config, ...JSON.parse(configText) };
    } catch (error) {
      warn(`Could not parse coverage config: ${error.message}. Using defaults.`);
    }
  }
  const ignoredFilePatterns = config.ignoredFiles.map((glob) => globToRegex(glob));
  const ignoredPackages = new Set(config.ignoredPackages);

  // 2. Public workspace packages touched by this PR.
  const changedFiles = reader.changedFiles({ base, head });
  const workspaceRe = /^(core|plugins)\/([^/]+)\//;
  const touchedDirs = new Set(
    changedFiles.map((f) => workspaceRe.exec(f)).filter(Boolean).map((m) => `${m[1]}/${m[2]}`),
  );
  const packageByDir = new Map();
  for (const dir of touchedDirs) {
    const text = reader.readFile({ ref: head, path: `${dir}/package.json` });
    if (!text) continue;
    try {
      const pkg = JSON.parse(text);
      if (pkg.name && !pkg.private) packageByDir.set(dir, pkg.name);
    } catch (error) {
      warn(`Could not parse ${dir}/package.json: ${error.message}`);
    }
  }

  // 3. Packages with a non-ignored code change.
  const changedPackages = new Set();
  for (const file of changedFiles) {
    for (const [dir, name] of packageByDir) {
      if (!file.startsWith(`${dir}/`)) continue;
      const relative = file.slice(dir.length + 1);
      if (!ignoredPackages.has(name) && !ignoredFilePatterns.some((re) => re.test(relative))) {
        changedPackages.add(name);
      }
      break;
    }
  }

  // 4. Packages named by the changesets at the PR head.
  const covered = new Set();
  if (changedPackages.size > 0) {
    for (const name of reader.listFiles({ ref: head, path: ".changeset" })) {
      if (!name.endsWith(".md") || name === "README.md") continue;
      const content = reader.readFile({ ref: head, path: `.changeset/${name}` });
      for (const pkg of changesetPackages(content ?? "")) covered.add(pkg);
    }
  }
  return [...changedPackages].filter((name) => !covered.has(name)).toSorted();
}

/**
 * The "Version Packages" PR that changesets/action opens consumes the pending
 * changesets (it deletes them and bumps the versions), so by design every
 * package it touches looks uncovered. It is exempt.
 * @param {string | undefined} headRef
 */
export function isVersionPackagesBranch(headRef) {
  return typeof headRef === "string" && headRef.startsWith("changeset-release/");
}

/**
 * @param {{ github: object, context: object, core: object }} props - the actions/github-script globals
 */
export default async function changesetCoverage({ github, context, core }) {
  const { owner, repo } = context.repo;
  const pr = context.payload.pull_request;
  const canComment = pr.head.repo?.full_name === context.payload.repository.full_name;
  const versionPackages = isVersionPackagesBranch(pr.head.ref);
  if (versionPackages) core.info("Version Packages PR: changesets are consumed here, coverage is not checked.");
  const missing = versionPackages
    ? []
    : uncoveredPackages({
        reader: gitReader({ cwd: process.env.GITHUB_WORKSPACE }),
        base: pr.base.sha,
        head: pr.head.sha,
        configRef: pr.base.sha,
        warn: (message) => core.warning(message),
      });

  // 5. Keep one informational comment in sync.
  const issue = { owner, repo, issue_number: pr.number };
  const comments = canComment ? await github.paginate(github.rest.issues.listComments, issue) : [];
  const existing = comments.find((c) => c.body?.includes(MARKER));

  if (missing.length === 0) {
    core.info("Every package with a code change is covered by a changeset.");
    if (existing) await github.rest.issues.deleteComment({ owner, repo, comment_id: existing.id });
    return;
  }

  const body = [
    MARKER,
    "## 📦 Changeset Coverage Incomplete",
    "",
    "The following packages have **code changes** but are not included in any changeset:",
    "",
    ...missing.map((name) => `- \`${name}\``),
    "",
    "⚠️ Please add a changeset entry for each of the listed packages before merging.",
  ].join("\n");
  core.warning(`Missing changeset coverage for: ${missing.join(", ")}`);
  await core.summary.addRaw(body).write();
  if (!canComment) return;
  await (existing
    ? github.rest.issues.updateComment({ owner, repo, comment_id: existing.id, body })
    : github.rest.issues.createComment({ ...issue, body }));
}
