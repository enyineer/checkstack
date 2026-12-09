/**
 * Changeset coverage: every PUBLIC workspace package with a code change in the
 * PR must be named in some changeset. Informational: posts (or updates) one
 * comment listing the uncovered packages and deletes it once all are covered.
 *
 * Source data is read through the GitHub API at the PR head (JSON config and
 * changeset frontmatter are data, never executed). Files ignored per package
 * come from `.changeset/coverage-config.json` on the DEFAULT branch, so a PR
 * cannot widen its own exemptions.
 *
 * Imported from `actions/github-script` in `.github/workflows/pr-checks.yml`.
 */
import { Buffer } from "node:buffer";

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
 * @param {{ github: object, context: object, core: object }} props - the actions/github-script globals
 */
export default async function changesetCoverage({ github, context, core }) {
  const { owner, repo } = context.repo;
  const pr = context.payload.pull_request;
  const headSha = pr.head.sha;
  const canComment = pr.head.repo?.full_name === context.payload.repository.full_name;

  /** @param {string} filePath @param {string} [ref] */
  async function fetchFileText(filePath, ref) {
    try {
      const res = await github.rest.repos.getContent({ owner, repo, path: filePath, ref });
      if (Array.isArray(res.data) || res.data.type !== "file" || !res.data.content) return null;
      return Buffer.from(res.data.content, "base64").toString("utf8");
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }

  /** @param {string} dirPath @param {string} ref */
  async function listDir(dirPath, ref) {
    try {
      const res = await github.rest.repos.getContent({ owner, repo, path: dirPath, ref });
      return Array.isArray(res.data) ? res.data : [];
    } catch (error) {
      if (error.status === 404) return [];
      throw error;
    }
  }

  // 1. Coverage config from the default branch (trusted).
  let config = { ignoredFiles: [], ignoredPackages: [] };
  const configText = await fetchFileText(".changeset/coverage-config.json");
  if (configText) {
    try {
      config = JSON.parse(configText);
    } catch (error) {
      core.warning(`Could not parse coverage config: ${error.message}. Using defaults.`);
    }
  }
  const ignoredFilePatterns = config.ignoredFiles.map((glob) => globToRegex(glob));
  const ignoredPackages = new Set(config.ignoredPackages);

  // 2. Public workspace packages touched by this PR.
  const changedFiles = await github.paginate(github.rest.pulls.listFiles, {
    owner,
    repo,
    pull_number: pr.number,
  });
  const workspaceRe = /^(core|plugins)\/([^/]+)\//;
  const touchedDirs = new Set(
    changedFiles.map((f) => workspaceRe.exec(f.filename)).filter(Boolean).map((m) => `${m[1]}/${m[2]}`),
  );
  const packageByDir = new Map();
  for (const dir of touchedDirs) {
    const text = await fetchFileText(`${dir}/package.json`, headSha);
    if (!text) continue;
    try {
      const pkg = JSON.parse(text);
      if (pkg.name && !pkg.private) packageByDir.set(dir, pkg.name);
    } catch (error) {
      core.warning(`Could not parse ${dir}/package.json: ${error.message}`);
    }
  }

  // 3. Packages with a non-ignored code change.
  const changedPackages = new Set();
  for (const file of changedFiles) {
    for (const [dir, name] of packageByDir) {
      if (!file.filename.startsWith(`${dir}/`)) continue;
      const relative = file.filename.slice(dir.length + 1);
      if (!ignoredPackages.has(name) && !ignoredFilePatterns.some((re) => re.test(relative))) {
        changedPackages.add(name);
      }
      break;
    }
  }

  // 4. Packages named by the changesets at the PR head.
  const covered = new Set();
  if (changedPackages.size > 0) {
    for (const entry of await listDir(".changeset", headSha)) {
      if (entry.type !== "file" || !entry.name.endsWith(".md") || entry.name === "README.md") continue;
      const content = await fetchFileText(`.changeset/${entry.name}`, headSha);
      for (const name of changesetPackages(content ?? "")) covered.add(name);
    }
  }
  const missing = [...changedPackages].filter((name) => !covered.has(name)).toSorted();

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
