---
title: "CI workflows"
description: "What each GitHub Actions workflow does, how the PR Checks report works, and how every action and image is pinned to a hash."
---

Checkstack's CI lives in `.github/workflows/` and shares three composite
actions in `.github/actions/`. This page is the reference for what runs when,
which job to read when a PR fails, and the pinning rules every workflow change
must follow.

## Workflows

| Workflow | Trigger | What it does |
|----------|---------|--------------|
| `pr-checks.yml` | Pull request into `main` | Every gate a PR must pass, aggregated into one `Report` check |
| `release.yml` | Push to `main` | The `version` job opens or updates the Version Packages PR without an approval. Once that PR is merged and a package version is missing from npm, the `release` job (in the `npm-publish` environment) publishes to npm, then the Docker images and the GitHub release are built |
| `release-candidate.yml` | Push of a `v<major>.<minor>.<patch>-rc.<n>` tag | Versions the tagged commit as a release candidate, builds both Docker images tagged with the candidate version only (never `latest`), publishes the npm packages under the `rc` dist-tag and creates a GitHub pre-release, so a branch can be deployed and tried before it is merged. The npm job runs in the `npm-publish` environment |
| `deploy-docs.yml` | Push to `main` touching `docs/` or `core/ui/` | Builds the docs and Storybook, then deploys them to GitHub Pages |
| `deploy-usage-ingest.yml` | Called by `release.yml` when a stable release was published (never for a release candidate), or manual | Tests the usage-reporting ingest Worker, applies its D1 migrations and deploys it to Cloudflare (environment `usage-ingest`, secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`), then applies the rate-limiting rules from `core/usage-ingest/edge/rate-limits.ts` |
| `security-maintenance.yml` | Daily, 06:00 UTC | Scans the published image and the dependency graph, runs zizmor's online workflow audits, prunes redundant overrides, opens remediation PRs (see [Security maintenance](/checkstack/developer-guide/tooling/security-maintenance/)) |
| `renovate-changeset.yml` | Renovate lock-file-maintenance PR | Writes the changeset that makes a lockfile refresh release |
| `issue-labeler.yml` | Issue opened | Adds the `criticality-*` label chosen in the bug form |

> [!NOTE]
> `NPM_TOKEN` is a secret of the `npm-publish` environment, which only `main` and `v*` tags may use. A workflow running on any other branch cannot read it. Add a required reviewer to that environment to approve each publish, release candidates included.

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
> never arrives. `Report` fails whenever any gating job fails or is cancelled,
> including jobs that were skipped because the dependency gate failed.

Each job writes its output to `/tmp/<job>-output.txt` with `cmd 2>&1 | tee`.
The workflows set `defaults.run.shell: bash`, which runs with `pipefail`, so the
step fails when the command fails and the output is still uploaded for the
report.

## Release candidates

To try a change on a real deployment before it is released, tag the commit and push the tag:

```bash
git tag v1.0.0-rc.1
git push origin v1.0.0-rc.1
```

A tag push runs the workflow file of the tagged commit, so this works on a branch that is not merged yet. Each job runs `bun run version-release-candidate 1.0.0-rc.1` in its own checkout: changesets in snapshot mode give every bumped package `<next version>-rc.1`, and nothing is committed. The version in the tag must be the Checkstack version the pending changesets produce, or the run fails and names the right tag.

When it finishes:

- Deploy `ghcr.io/enyineer/checkstack:1.0.0-rc.1`. The app reports `1.0.0-rc.1`.
- Install a package with `bun add @checkstack/common@rc`. A plain install still resolves to the release, because the candidate never moves npm's `latest` dist-tag.

> [!WARNING]
> A candidate runs its database migrations on startup. Deploying it over an existing installation upgrades that database, and the previous release may not start on it again. Back up the database first.

`bun run check:changesets` (part of the Repository checks) validates every pending changeset, because `changeset version` aborts on the first malformed one.

`bun run check:plugin-pack` (also part of the Repository checks) runs `plugin-pack --validate-only` on every package the release would validate, so a plugin doctor finding fails the pull request instead of stopping a publish halfway.

## Shared composite actions

- `bun-install` sets up Node from `.node-version` (Node 26 LTS) and Bun from
  `packageManager` in the root `package.json`, then runs a frozen install with
  the package store cached.
  Pass `cache: "false"` in a job that publishes or pushes, so a cache entry
  written by a PR run never reaches a privileged job.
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

  ```yaml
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
