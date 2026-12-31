/**
 * Lets a PR run reuse the green result of an earlier run of the same PR: a lane
 * whose inputs did not change is not run again.
 *
 * Every lane has a fingerprint: a hash of all files that can influence it. A
 * lane that passed leaves a marker under its fingerprint in the Actions cache
 * (`record_green` in pr-checks.yml); a later run that finds the marker skips
 * the lane. Caches of a PR are visible to that PR only, so no PR can mark
 * anything green for another one or for main.
 *
 * `ignores` lists what a lane can NOT depend on. It is a deny list on purpose:
 * a new folder counts for every lane until somebody shows that it does not
 * matter. `scripts/ci-lanes.test.ts` checks the lists against the package graph.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";

/** Notes for people and agents, and release bookkeeping: no lane below reads them. */
const NOTES = [/^\.changeset\//, /^plans\//, /^\.claude\//, /^api-report\//, /^api-snapshots\//];
/** Images are built and tested by other lanes. */
const IMAGES = [/^Dockerfile/, /^docker-entrypoint/, /^deploy\//];
const BACKENDS = [/^(core|plugins)\/[^/]*-backend(-api)?\//];
/** Not the frontend test helpers: backend packages use them in tests. */
const FRONTENDS = [/^(core|plugins)\/(?!test-utils-)[^/]*-frontend\//];
const DOCS = [/^docs\//];

/** @type {Record<string, { ignores: RegExp[], usesBase?: boolean }>} */
export const LANES = {
  // Reads the whole repository (guards) and compares with the base branch.
  test: { ignores: [], usesBase: true },
  // Scaffolds into a copy of the repository and runs its checks.
  scaffold_matrix: { ignores: [/^plans\//], usesBase: true },
  storybook: {
    ignores: [...NOTES, ...IMAGES, ...BACKENDS, ...DOCS, /^core\/e2e\//],
  },
  protocol_integration: {
    ignores: [...NOTES, ...IMAGES, ...FRONTENDS, ...DOCS, /^core\/e2e\//],
  },
  // Both boot the built app; e2e and the images contain the docs.
  integration: { ignores: NOTES },
  e2e: { ignores: NOTES },
  kubernetes_integration: { ignores: NOTES },
  browser_image: { ignores: NOTES },
};

/**
 * @param {{ lane: string, file: string }} props
 * @returns {boolean}
 */
export function countsFor({ lane, file }) {
  return !LANES[lane].ignores.some((pattern) => pattern.test(file));
}

/**
 * @param {{ lane: string, tree: string[], base: string, week: string }} props
 *   `tree`: the lines of `git ls-tree -r HEAD` ("<mode> blob <sha>\t<path>").
 */
export function fingerprint({ lane, tree, base, week }) {
  const hash = createHash("sha256");
  // Lanes also use things outside the repository (images, registries, OS
  // packages), so a result is reused for the rest of the week at most.
  hash.update(`${lane}\n${week}\n${LANES[lane].usesBase ? base : ""}\n`);
  for (const line of tree) {
    const file = line.slice(line.indexOf("\t") + 1);
    if (countsFor({ lane, file })) hash.update(`${line}\n`);
  }
  return hash.digest("hex").slice(0, 32);
}

/** @param {{ now: Date }} props Monday of the week, UTC. */
export function weekOf({ now }) {
  const day = new Date(now);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

/** @param {string[]} args */
const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }).trim();

function main() {
  // `core.quotePath=false`: paths are compared as they are.
  const tree = git("-c", "core.quotePath=false", "ls-tree", "-r", "HEAD").split("\n");
  const base = git("rev-parse", "HEAD^1");
  const week = weekOf({ now: new Date() });
  const lines = Object.keys(LANES).map(
    (lane) => `${lane}=green-${lane}-${fingerprint({ lane, tree, base, week })}`,
  );
  process.stdout.write(`${lines.join("\n")}\n`);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
