---
"@checkstack/common": major
"@checkstack/frontend-api": major
"@checkstack/ui": minor
"@checkstack/problems-common": major
"@checkstack/problems-backend-api": major
"@checkstack/problems-backend": major
"@checkstack/problems-frontend": major
"@checkstack/healthcheck-backend": patch
---

Problem story foundation: the problem page now leads with what is wrong in plain language and never shows a raw id.

- `@checkstack/common`: `StoredText` (`StoredTextSchema`, `toStoredText({ ref, params })`, `resolveStoredText`) for text that is persisted as JSON and still translatable.
- `@checkstack/frontend-api`: `useText()` resolves `StoredText`; the `DisplayNameRegistry` (`registerDisplayNameNamespace`, `FrontendPlugin.displayNames`, `useDefinitionNameLookup`) lets the owning plugin name its ids with a batched, deduplicated lookup; `usePluginClientFactory`.
- `@checkstack/ui`: `DefinitionName`, `useDefinitionName(s)` (stored label, then registry, then "Unknown {noun}", skeleton while loading, raw id only as a tooltip).
- `@checkstack/problems-common`: `ProblemStorySchema` (findings, groups, items, facts, links), `diffStories`, `defineStoryLinkResolver` and `resolveStoryLinks`; `ProblemDetail` gains `story`, `storyAtOpen` and `hasStory`, `ProblemSummary` gains `trend`.
- `@checkstack/problems-backend-api` / `@checkstack/problems-backend`: `report()` accepts an optional `story`; stored in three new nullable columns (new migration), recomputed on every report and at close, with `trend`. Old rows read back a default story built from title and summary. An unknown kind shows "Unknown problem type" instead of its id.
- `@checkstack/problems-frontend`: the problem page is rebuilt: headline and trend, action bar, grouped findings with then-to-now deltas, "Where to look" links resolved through their owners, timeline and technical details folded away; kinds without a story keep their evidence renderer in the findings position.
- `@checkstack/healthcheck-backend`: test fixtures follow the new snapshot shape.

BREAKING CHANGES:
- `ProblemSnapshot` and `ProblemDetail` carry a required `story`; `DisplayNameNamespace.noun` is required.
- `useText()` now accepts `Text | StoredText`.
