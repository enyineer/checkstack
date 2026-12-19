---
"@checkstack/scripts": minor
"@checkstack/dev-server": patch
"@checkstack/tracestream-frontend": patch
---

Add `checkstack-scripts compat`, a CI check for plugin authors (like Grafana's `is-compatible`). It scans a plugin's source for `@checkstack/*` imports (named, type, default, namespace, subpath, re-export, dynamic) and verifies each against the `exports-snapshot.json` that every published package now ships, reporting removed exports and entry points with file:line and exiting 1 on errors. `--against <dir>` checks another set of snapshots, `--strict` makes a missing snapshot an error, `--json` prints JSON.

Every published `@checkstack/*` package gets a generated `exports-snapshot.json` (entry points, exported names and their kind, resolved with the TypeScript compiler API); `bun run generate:export-snapshots` writes them and `generate:export-snapshots:check` runs in PR checks. `typescript` moves from a dev dependency to a dependency of `@checkstack/scripts`. The standalone plugin template gains a `.github/workflows/ci.yml` (install, doctor, compat, typecheck, lint, test; actions pinned by SHA).
