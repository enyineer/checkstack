# Rules for every extensibility work-package agent (wave 2)

Worktree (always `cd` to this absolute path first):
`/Users/nicoenking/Development/Projects/node/checkstack/.claude/worktrees/checkstack-design-navigation-2c2c1a`

Goal: Checkstack 1.0 freezes every plugin-facing contract. Anything that would
break plugin authors (or persisted data) if fixed AFTER 1.0 is fixed NOW. You
must close EVERY finding assigned to you. Do not shrug any off. If you decide
one is genuinely fine as is, write it under "Considered and accepted" in your
status file with the exact reason; I review each one.

## Read first
- `.claude/rules/*.md` (CLAUDE.md lists them): dependencies, migrations, rlac,
  state-and-scale, testing, code-style-guide, changesets, docs-style, docs-index.
- `plans/extensibility-1.0/report.md`, `shapesA.md`, `shapesB.md`, `shapesC.md`
  (findings by id), `WP1-leftovers.md` (what WP1/WP6/WP6b already closed and
  what they handed to you).

## Already-built primitives you MUST use (do not reinvent)
- `@checkstack/common`: `RegistryDefinition` (+ `registry-meta.ts`: docsUrl,
  category, order, deprecated, stability, since, keywords, capabilities), `Text`
  + `resolveText`, `ConnectionTestOutcome` + `runConnectionTest`
  (`connection-test.ts`), qualified ids (`qualified-id.ts`: qualifyId,
  parseQualifiedId, isQualifiedBy, assertQualifiedBy, qualifiedIdSchema),
  `versionedConfigOf`, `Versioned`.
- `@checkstack/drizzle-helper`: `qualifyIdsSql` for the data migration when a
  persisted id becomes qualified.
- `@checkstack/backend-api`: `createOwnedRegistry` / `createOwnedList`
  (`owned-registry.ts`: throw on duplicate naming both plugins,
  `unregisterByOwner`); object-arg env API (`registerService({ref, impl})`,
  `registerExtensionPoint({ref, create})`, `registerCleanup`,
  `createExtensionPoint({id, ...})`); plugin-bound `coreServices.eventBus`
  (`subscribe({hook, listener})`, auto-unsubscribed on uninstall);
  `emitHook({hook, payload})`, `onHook({hook, listener})`;
  `rpcClientAs({applicationId})`; `notFound({what,id})`.
- Guards that already exist and must stay green: `scripts/registry-owned.test.ts`,
  `scripts/plugin-facing-object-args.test.ts` (its allow-list holds items owned
  by you: REMOVE your entries from it when you fix them),
  `scripts/backend-api-surface.test.ts`, dependency-direction check, ESLint
  cross-domain rules, `check:manage-capabilities`.

## Hard rules
- NEVER commit, push, `git stash`, reset or checkout files. No docker prune.
- Other agents edit this same worktree AT THE SAME TIME. Stay inside your
  package scope (given in your brief). If your API change forces a caller
  change in another package, make only that mechanical call-site edit, and
  re-read the file right before editing. Never revert or "fix" someone else's
  in-progress change; if their code breaks your build, note it and move on.
- Do NOT run `bun run generate:docs-index` (shared generated file; I regenerate
  it once at the end). Do NOT edit `plans/extensibility-1.0/WP1-leftovers.md`;
  write your own `plans/extensibility-1.0/<your-WP>-status.md`.
- `bun run typecheck:references:generate` after adding/removing a workspace dep.
- No deprecations, no compatibility shims or re-exports of moved APIs: remove
  the old API and migrate every in-repo caller (pre-1.0 breaks are fine).
  Persisted DATA must survive: append-only Drizzle migrations generated with
  the package's `generate` script; data SQL (e.g. `qualifyIdsSql`) hand-added
  to the newly generated file. Verify already-populated DBs, not just fresh.
- Every persisted id a plugin contributes must be qualified `<pluginId>.<id>`
  (or verified against the calling plugin), with a data migration.
- Every registry: owned (duplicate throws naming both plugins, removed on
  uninstall). Every plugin-facing function/method: one typed object argument.
  Every user-visible label/description in a contract: `Text`. Every
  persisted plugin-supplied schema: `Versioned`. Every plugin-facing
  subscription: returns/records an unsubscribe and is cleaned up on uninstall.
- Contracts belong in `*-backend-api` / `*-common`, never only in the
  implementation package; internals stay unexported.
- TDD with `bun:test`; behavioral tests for authz; a repo guard test for each
  new bug class you find. No `any`, no eslint-disable for any. zod schemas for
  validation. Object-destructured params.
- Changesets: breaking = major with a `BREAKING CHANGES:` list (RC phase),
  else minor/patch. Docs under `docs/src/content/docs/` updated in the same
  change (no em-dashes, Starlight frontmatter). Update api-snapshots / export
  snapshots for your packages with the repo scripts (`--accept-breaking`
  allowed; say so in the changeset).
- Verify before reporting: `bun run typecheck` (0 errors in your packages; list
  any in other packages and whether you caused them), `bun run lint` for your
  packages, `bun run test <your package paths and guards>`. Do NOT run the full
  suite (others run concurrently); I run it at the end. Never bare `bun test`.

## Report (final message)
Changed APIs (old -> new), migrations (and the populated-DB check), guards
added, tests, docs, changesets, and an explicit "Not done" list (should be
empty; if not, exactly why). Keep it factual.
