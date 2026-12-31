---
title: "CI workflows"
description: "What each GitHub Actions workflow does, how the PR Checks report works, and how every action and image is pinned to a hash."
---

Checkstack's CI lives in `.github/workflows/` and shares four composite
actions in `.github/actions/`. This page is the reference for what runs when,
which job to read when a PR fails, and the pinning rules every workflow change
must follow.

## Workflows

| Workflow | Trigger | What it does |
|----------|---------|--------------|
| `pr-checks.yml` | Pull request into `main` | Every gate a PR must pass, aggregated into one `Report` check |
| `release-preflight.yml` | Called first by `release.yml` and `release-candidate.yml`, or manual (`gh workflow run release-preflight.yml --ref <branch>`) | Builds all four images on both platforms, pushes them untagged by digest, then boots and tests the amd64 images (core ready, satellite start, Chromium launch, the browser image end-to-end specs, the upgrade of filled 0.149.0 and candidate instances). Releases nothing |
| `release.yml` | Push to `main`, or manual to repeat a release | The `version` job opens or updates the Version Packages PR without an approval. Once that PR is merged and the version has no `v<version>` git tag yet, the `preflight` job tests the images of that exact commit. Only when it is green does the `release` job (in the `npm-publish` environment) publish to npm and push the package git tags. Then the `tag` job creates `v<version>` on that commit, the tested images are tagged and the GitHub release is created |
| `release-candidate.yml` | Manual (`workflow_dispatch`) | Picks the next `v<version>-rc.<n>`, runs the preflight on the commit, tags the tested images with the candidate version only (never `latest`), creates the git tag, publishes the npm packages under the `rc` dist-tag and creates a GitHub pre-release, so a branch can be deployed and tried before it is merged. The npm job runs in the `npm-publish` environment |
| `deploy-docs.yml` | Push to `main` touching `docs/` or `core/ui/` | Builds the docs and Storybook, then deploys them to GitHub Pages |
| `deploy-usage-ingest.yml` | Called by `release.yml` for the newest stable release (never for a release candidate), or manual | Tests the usage-reporting ingest Worker, applies its D1 migrations and deploys it to Cloudflare (environment `usage-ingest`, secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`), then applies the rate-limiting rules from `core/usage-ingest/edge/rate-limits.ts` |
| `security-maintenance.yml` | Daily, 06:00 UTC | Scans the published image and the dependency graph, runs zizmor's online workflow audits, prunes redundant overrides, opens remediation PRs (see [Security maintenance](/checkstack/developer-guide/tooling/security-maintenance/)) |
| `renovate-changeset.yml` | Renovate lock-file-maintenance PR | Writes the changeset that makes a lockfile refresh release |
| `sync-backstage-docs.yml` | Daily, 05:17 UTC, manual, or when the Backstage plugin is released | Moves the pin of the [Backstage plugin docs](/checkstack/developer-guide/tooling/backstage-docs-sync/) to its latest release, regenerates the docs index and opens a PR |
| `twilio-smoke.yml` | Manual | Places a real call through Twilio to test the voice provider. Every test is skipped without the repository secrets |
| `issue-labeler.yml` | Issue opened | Adds the `criticality-*` label chosen in the bug form |

> [!NOTE]
> `NPM_TOKEN` is a secret of the `npm-publish` environment, which only the refs in its deployment policy may use (`main` and `v*` tags). Add a required reviewer to that environment to approve each publish, release candidates included. A candidate cut from another branch only publishes to npm when that branch is allowed by the environment's deployment policy.

## PR Checks

`pr-checks.yml` runs these jobs:

- `security_deps` scans `bun.lock` (devDependencies included) before anything
  runs `bun install`. Every installing job `needs:` it, so dependency code with
  a fixable CVE never runs in a job that holds a token.
- `security` scans the OS packages of the production image, in parallel.
- `workflows` lints `.github/` with actionlint and zizmor. When the PR changes `.github/`, zizmor also runs its online audits (known-vulnerable actions, impostor commits, stale refs), so a bad pin fails the PR that introduces it. Otherwise it runs with `--offline`: the online audits query the GitHub API for every pinned action, and every job of the repository shares one hourly API budget. `security-maintenance.yml` re-runs the online audits daily for pins that did not change.
- `checks` runs the repository guards: generated files are current
  (`generate:*:check`), migrations match every schema, capabilities, input
  bounds, IA placement, RLAC gating, dependency direction, AI exposure, API
  stability, Storybook coverage and docs paths. Every guard runs even when an
  earlier one fails. `scripts/ci-runs-every-check.test.ts` fails when a
  `check:*` or `*:check` script in the root `package.json` is not reached from
  a workflow, or is missing from `bun run check` (`scripts/run-all.ts`), so a
  new guard cannot be added without wiring it into CI. A convenience subset of
  `bun run test` is a `test:*` script (for example `test:forms`), not a check.
- `test` also runs the docs link guard (`scripts/docs-links.test.ts`): a
  relative link, a root link outside `/checkstack/` or a `/checkstack/` link
  that names no page fails it.
- `typecheck`, `lint`, `deps`, `test`, `storybook`, `integration` and the
  sharded `e2e` suite. `test` runs `bun run test`, the same harness as a local
  run.
- `changesets` comments when a public package changed without a changeset. It
  is informational and not part of the gate.
- `report` turns every job result into one table, writes it to the job summary
  and replaces its previous PR comment with a new one. The comment includes the
  tail of each failed job's output and how to reproduce it locally. After the
  fourth consecutive failed run it adds an escalation note.

> [!IMPORTANT]
> The `pr-checks` ruleset on `main` requires `Report` and `GitGuardian Security
> Checks`, with the branch up to date. Keep the job name `Report` when you
> change the workflow: renaming it leaves the ruleset waiting for a check that
> never arrives. `Report` fails whenever any gating job fails or is canceled,
> including jobs that were skipped because the dependency gate failed.

Each job writes its output to `/tmp/<job>-output.txt` with `cmd 2>&1 | tee`.
The workflows set `defaults.run.shell: bash`, which runs with `pipefail`, so the
step fails when the command fails and the output is still uploaded for the
report.

### Lanes that already passed

A push to a PR does not repeat a lane whose inputs did not change since it last passed on this PR. The `scope` job hashes, for every lane, all files that can influence it (`.github/scripts/ci-lanes.mjs`) and looks for a marker with that hash in the Actions cache. `record_green` writes the marker after the lane has passed, with every shard. The report then shows **Passed before, nothing it tests has changed**.

- Storybook ignores backend packages, and the protocol tests ignore frontend packages. The unit tests always count every file and the base branch.
- `ignores` is a deny list: a new folder counts for every lane until you add it. `scripts/ci-lanes.test.ts` fails when an ignored package is used by the lane's tests.
- A result is reused for at most a week, because lanes also use images and packages from outside the repository.
- Storybook, the longest lane, runs in four parts (`--shard=1/4`); it counts as passed only when all four did.
- **Re-run all jobs** on GitHub runs every lane again.
- Repository checks, typecheck, lint and the security scans always run.

To see the hashes of your working tree's last commit:

```bash
node .github/scripts/ci-lanes.mjs
```

## Release preflight

A release must never burn a git tag, an npm publish or an image tag on an image that does not work. `release-preflight.yml` therefore builds and tests every image **before** anything irreversible happens, and both release workflows need it:

```text
release-candidate.yml                 release.yml (push to main)
  plan (next rc number)                 version (Version Packages PR)
    preflight                             preflight   (only when a release is due)
      publish-images (tag the digests)      release     (npm publish, approval)
        tag (git tag on the tested sha)       tag       (v<version> on the released sha)
          npm (rc dist-tag, approval)           docker-merge (tag the digests), deploy-usage-ingest
            github-prerelease                     create-github-release
```

The preflight runs these jobs:

1. `guards`: the Dockerfile guard tests and `docker build --check` for all four Dockerfiles.
2. `build`: eight native builds (four images, amd64 on `ubuntu-latest`, arm64 on `ubuntu-24.04-arm`), each pushed **untagged by digest**.
3. `test-images`: pulls the amd64 digests, boots `checkstack` against Postgres and waits for `/.checkstack/ready`, starts `checkstack-satellite`, runs `ping` in all four images, and launches the Chromium of both `-browser` images (the installed version goes into the job summary).
4. `test-browser-images`: runs `core/e2e/satellite-browser-image.e2e.it.test.ts` and `core/e2e/browser-editor-image.e2e.it.test.ts` against the pushed `-browser` digests.
5. `test-upgrade`: `core/e2e/upgrade/run.ts` starts the released 0.149.0 image and the last release candidate, fills them through their own APIs, and starts the images under test on that data. Everything must read the same and keep working with no manual step. It also covers a boot that dies halfway, two pods starting at once, an old and a new pod side by side, a large history, the new satellite on the old core, BullMQ jobs that sat in Redis for weeks (`queue-leftovers.ts`), and plugins installed at runtime (`installed-plugins.ts`). Its paths are split over three matrix jobs and, inside a job, run at the same time on stacks of their own (`paths.ts`); checks that wait for a schedule wait together, and every run prints how long each check and phase took. Extend a seed (`seed-0.149.ts`, `seed-candidate.ts`) and its `verify` file when you change something that is stored.

The shipped bytes are the tested bytes: the publish stage (the `publish-image-tags` composite action) only assembles those same digests into a manifest and tags it, it never rebuilds. An untagged digest is not a release.

`scripts/release-preflight-order.test.ts` parses both workflows and fails when a job that publishes npm, pushes a git tag, tags a release image, creates a GitHub release or deploys the usage worker does not transitively `needs:` the preflight, or when `release-candidate.yml` is triggered by a tag push. Run the same preflight on any branch without releasing:

```bash
gh workflow run release-preflight.yml --ref my-branch
```

## Repeat or complete a release

The git tag `v<version>` says which commit a version is. `scripts/release-plan.ts` reads it to decide what a run may do:

| `v<version>` | What `release.yml` does |
|--------------|-------------------------|
| Does not exist | Everything, however much an earlier attempt finished. Packages that are already on npm are skipped, and package git tags that attempt did not push are pushed |
| On the commit of the run | The same: it repeats the release of that commit |
| On another commit | Never touches the images, the GitHub release or the usage worker. A push publishes packages that are new to npm; a manual run fails |

When a release stops halfway, re-run the failed jobs of that run. When that is no longer possible (the tested image digests are kept for 7 days), start the workflow again:

```bash
# v1.0.0 exists: rebuild, test and tag the images of exactly that commit again
gh workflow run release.yml --ref v1.0.0

# v1.0.0 does not exist yet: finish the release from main
gh workflow run release.yml --ref main
```

A manual run is refused on any other branch, on a commit with pending changesets, and on a commit that is not the released one, so unreleased code can never replace the images of a published version. Every run passes the preflight and the `npm-publish` approval. `latest` only moves to the highest released version, so repeating an older release leaves it alone.

> [!NOTE]
> GitHub may refuse to let the workflow create the tag when `main` has moved on in the meantime. The `tag` job then prints the `git push` command: run it, then re-run the failed jobs.

## Release candidates

To try a change on a real deployment before it is released, start the workflow on the branch. You do not create a tag yourself: the workflow creates `v<version>-rc.<n>` on the tested commit once the images are published.

```bash
# The next candidate of the newest rc line (v1.0.0-rc.17 after v1.0.0-rc.16)
gh workflow run release-candidate.yml --ref my-branch

# A new version line, or an explicit candidate number
gh workflow run release-candidate.yml --ref my-branch -f version=1.1.0 -f rc=1
```

The number is chosen inside the run, and a workflow-wide concurrency group makes a second dispatch wait, so two runs cannot race for the same candidate. A run that fails in the preflight leaves no tag behind, so the number is reused. Each build runs `bun run version-release-candidate 1.0.0-rc.17` in its own checkout: changesets in snapshot mode give every bumped package `<next version>-rc.17`, and nothing is committed. The version must be the Checkstack version the pending changesets produce, or the preflight fails and names the right one.

When it finishes:

- Deploy `ghcr.io/enyineer/checkstack:1.0.0-rc.1`. The app reports `1.0.0-rc.1`.
- Install a package with `bun add @checkstack/common@rc`. A plain install still resolves to the release, because the candidate never moves npm's `latest` dist-tag.

> [!WARNING]
> A candidate runs its database migrations on startup. Deploying it over an existing installation upgrades that database, and the previous release may not start on it again. Back up the database first.

`bun run check:changesets` (part of the Repository checks) validates every pending changeset, because `changeset version` aborts on the first malformed one. While the 1.0 release is pending, it also warns about every public package that is still on 0.x without a `major` bump, because every public package becomes 1.0 in that release. The unit test `scripts/first-stable-release.test.ts` fails for the same packages, so add yours to `.changeset/release-1-0-0.md` before you merge it.

`bun run check:plugin-pack` (also part of the Repository checks) runs `plugin-pack --validate-only` on every package the release would validate, so a plugin doctor finding fails the pull request instead of stopping a publish halfway.

The PR checks are not repeated for a candidate. The workflow requires a green `Report` for exactly the commit it releases and adds only what the PR checks do not cover: the images and the upgrade from 0.x. Pass `-f allow-unchecked=true` to release a commit without green PR checks.

## Shared composite actions

- `bun-install` sets up Node from `.node-version` (Node 26 LTS) and Bun from
  `packageManager` in the root `package.json`, then runs a frozen install with
  the package store cached.
  Pass `cache: "false"` in a job that publishes or pushes, so a cache entry
  written by a PR run never reaches a privileged job.
- `publish-image-tags` assembles the tested per-platform digests of one image into a multi-arch manifest and applies the given tags.
- `lfs-cache` restores the Git LFS store and pulls only missing objects.
- `trivy-scan` runs a Trivy scan, normalizes the findings to
  `[{ id, pkg, installed, fixed, sev }]`, annotates unfixed ones as warnings
  and, with `fail-on-fixable`, fails on any finding that has an upgrade path.

## Pinning and hardening rules

Every workflow change must keep these properties. The `workflows` job
enforces them with zizmor (config in `.github/zizmor.yml`).

- Pin every action, first- or third-party, to a full commit SHA with the
  release tag as a trailing comment:

  ```yaml
  - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
  ```

- Pin container images by digest, and mark tool versions that no built-in
  Renovate manager sees with a `# renovate:` comment on the line above:

  ```yaml partial
  # renovate: datasource=docker depName=rhysd/actionlint
  ACTIONLINT_IMAGE: rhysd/actionlint:1.7.12@sha256:b1934ee5f1c509618f2508e6eb47ee0d3520686341fec936f3b79331f9315667
  ```

- Set `permissions: {}` or `contents: read` at the workflow level and grant
  each job only the scopes it uses.
- Check out with `persist-credentials: false` unless a later step pushes or
  pulls Git LFS with those credentials; mark the exception with
  `# zizmor: ignore[artipacked]` and the reason.
- Never put `${{ }}` expressions inside a `run:` script. Pass them through
  `env:` and read the variable.

Renovate keeps the pins current: GitHub Actions, workflow images, the CI Node
version in `.node-version` and the `# renovate:` tools are updated in one grouped "CI dependencies" PR a week,
after a 3-day cooldown so a hijacked release tag is not adopted right away.

Run the same checks locally before pushing a workflow change:

```bash
brew install actionlint zizmor
actionlint
zizmor --offline .github
```
