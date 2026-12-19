# Common brief for every check-expansion build agent

You are building one work package (WP) of the check types expansion for
Checkstack 1.0. Read `plans/checks-expansion/PLAN.md` fully first: the bottom
sections ("Revision after critique" and "User decisions") OVERRIDE the draft
above them wherever they differ. Then read every file in `.claude/rules/`; they
are binding (collectors, migrations, dependencies, RLAC, state-and-scale,
testing, typecheck, docs, changesets).

## Hard rules
- Work only in your WP's area. Other agents are building other WPs in
  parallel on their own branches; do not touch their packages. If you must
  change a shared file (root package.json, bun.lock, docker-compose-it.yml,
  .github/workflows/pr-checks.yml, Dockerfiles, docs sidebar), keep the edit
  minimal and self-contained (append a block) so merges stay easy.
- Look at the closest existing plugin as the template (e.g.
  `plugins/healthcheck-redis-backend` for a simple protocol check,
  `plugins/healthcheck-http-backend` for HTTP, `plugins/healthcheck-jenkins-backend`
  for multiple collectors). Match its structure, naming, registration, result
  schema annotations (chart annotations, `x-*` hints), docs and tests exactly.
  New workspace packages: follow the existing package layout and run
  `bun run typecheck:references:generate`.
- Collectors fail ONLY on transport failure; every application result is an
  assertable metric (`.claude/rules/healthcheck-collectors.md`). Add the
  regression tests that rule asks for.
- TDD with bun's test runner. Run tests ONLY via `bun run test <paths>` (never
  bare `bun test`). Real-protocol integration tests: `*.it.test.ts` using the
  existing protocol-lane gating (`CHECKSTACK_IT=1 CHECKSTACK_IT_PROTOCOLS=1`,
  see how existing protocol IT tests use `describeItInProcess`) with services
  added to `docker-compose-it.yml` (pinned image tags, healthchecks, ports that
  don't clash with existing ones). Start those services locally and make the
  IT tests pass before you finish. Never touch checkstack.apps.home.arpa.
- zod for every schema; NEVER `any` or an eslint-disable for it; typed object
  args with destructuring; no positional args.
- Dependencies: no GPL/AGPL/LGPL-only libraries (project is Elastic-2.0); MIT /
  Apache-2.0 / BSD / ISC are fine. Bun's minimum release age is 3 days: pick a
  version published at least 3 days ago. State each new dependency and its
  license in your report.
- Data never breaks: API breaks are OK pre-1.0, persisted data must survive;
  migrations are append-only and generated with the package's `generate`
  script. No deprecations: refactor or remove old interfaces.
- Frontend: every bordered container carries its own opaque background; use
  `usePerformance().isLowPower` fallbacks for animations; mobile must work;
  never display raw ids where a name exists (there are guards for this);
  new `@checkstack/ui` components get a Storybook story.
- Docs: add/update pages under `docs/src/content/docs/` (frontmatter title +
  description, second person, no em-dashes, at least one runnable example),
  then `bun run generate:docs-index` and add a PATCH changeset for
  `@checkstack/ai-backend`.
- Changesets: one per changed package, `minor` for features (RC phase; a
  breaking change gets `major` with a "BREAKING CHANGES" list). NEVER mention
  `@checkstack/sdk` in a changeset.
- Every bug class you find gets a repo-wide guard test (list it in the report).
- Before finishing: `bun run lint`, `bun run typecheck`, the relevant
  `bun run test <paths>`, your IT tests, then `bun run check` from the repo
  root. All must pass. Commit your work on your branch in logical commits,
  each message ending with
  `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do NOT push.
  Never use bare `git stash`.

## Report (your final message)
1. Branch name and commit list.
2. What you built (packages, collectors, metrics, UI) in short bullets.
3. Checks run and their results (exact pass/fail counts).
4. New dependencies with versions and licenses.
5. Guard tests added.
6. Anything NOT done, any risk, any deviation from the plan, and why. Be
   honest: an unreported gap is worse than a reported one.
