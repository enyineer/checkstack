# Wave 2 common brief (problem stories, required display names, id sweep)

Read in this order: plans/problem-page/DESIGN.md (FINAL DECISIONS R1-R7 override everything above
them), plans/checks-expansion/BRIEF-COMMON.md (working rules), CLAUDE.md + .claude/rules/*.
The foundation is already on your branch (feat/problem-story). Its public API:

- Display names: in the OWNING frontend plugin, `createFrontendPlugin({ ..., displayNames: [{ namespace,
  noun /*required*/, resolve: async ({ ids, client }) => Record<id, Text|StoredText> }] })`.
  Render with `<DefinitionName namespace id saved? />` / `useDefinitionName(s)` from @checkstack/ui.
  One namespace has exactly one owner (a second owner throws). Never render a plugin-defined id as a
  label, never `split(".")` it, never `?? id`. Raw ids only in Technical details / tooltips /
  `data-id-display` areas.
- Stored text: `toStoredText({ ref: messages.x, params })` from @checkstack/common (StoredText =
  { key, default, params? }). Definitions use `Text`/`defineMessages`.
- Stories: `kind.report({ key, evidence, story })` with
  `story: { headline: StoredText, findings: [{ id, symptom: StoredText, items: [{ id, label: StoredText,
  context?: StoredText, state: "failing"|"ok", facts: [{ field: StoredText, value, expected? }] }] }],
  links: [{ namespace, kindId, label, resourceType, resourceId, role: "subject"|"primary"|"related" }] }`.
  Stable ids for groups and items (rule key / entry id / resource id - same thing on every run, so
  diffStories can match "when it opened" vs "now"). Facts carry only the CURRENT value; the platform
  diffs. Every link needs a resolver from its owning frontend plugin:
  `defineStoryLinkResolver({ scope, namespace, resolve: async ({ links, client }) => ({ [storyLinkKey(link)]: { name, href } | null }) })`
  (null = unreadable/missing -> hidden). See docs/src/content/docs/developer-guide/backend/problems.md
  "Tell the story" and core/problems-common/src for the exact types.

## What a good story looks like (the user's acceptance bar)
The user, on a phone, must understand WHAT broke in one sentence, without knowing Checkstack internals:
- headline: plain language, names the real subject from data (check/stream/system/automation name),
  never guessed, never an id. e.g. "4 of 5 metrics on Centrifugo & scrape targets stopped reporting".
- findings: grouped by symptom ("Stopped receiving samples", "Value dropped to 0"), items named after
  what they are (the metric/series/target/job/pattern/objective), facts with human field names and units.
- links: subject (role "subject"), the obvious next place to look (role "primary", e.g. "Open check",
  "Open stream", "Open run"), others "related".
- Copy: sentence case, no jargon, no em-dashes. Through defineMessages so it is i18n-ready.

## Required display names (R6)
Every interface/schema that introduces a plugin-defined id has a REQUIRED name (no `?`, no
`.optional()`, no default-to-id). Fix every in-tree caller. Breaking is allowed: changeset major bump
with "BREAKING CHANGES:" (never name @checkstack/sdk). Persisted data must survive (migrations if a
stored shape changes; append-only).

## Done means
- Unit tests for every story builder (stable ids across two runs, grouping, headline text, links) and
  for every display-name namespace; regression test for the leak you fixed.
- `bun run lint`, `bun run typecheck`, `bun run test` (never bare `bun test`), `bun run check` all pass
  in your worktree. Run the full `bun run test` once more after your last fix.
- Docs updated for any changed contract; docs-index regenerated + ai-backend patch changeset when docs change.
- Clean up every container/volume/image you create (`docker rm -fv`, `compose down -v`); never touch
  anything you did not create. Never push. Commit in your worktree only, messages ending with
  `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Report: commits, what changed, tests/check counts, screenshots paths, and an explicit list of anything
  not done or uncertain (leave no silent open items).
