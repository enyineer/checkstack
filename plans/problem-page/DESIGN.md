# Problem page + display names: merged design (draft for sign-off)

Merged from proposals A, B, C. Where they disagreed, the choice and reason is noted.

## 1. Root cause (all three agree)
- `core/healthcheck-backend/src/problem-reporter.ts` (`collectorEvidence()`) stores only the raw `collectorId`.
  The naming data already exists (`describeInstance`, `collectorItemLabels`, `explainRun` in
  `core/healthcheck-common/src/run-explanation.ts`) but evidence never uses it.
- Separately, ~15 screens fall back to a raw plugin-defined id (or `split(".")`) when a lookup misses.

## 2. Problem "story" (stored, i18n-ready) - B + C (A proposed frontend `diagnose()`)
Choice: computed by the owning kind's BACKEND reporter at report/update time and stored with the
problem, because notifications, AI tools, Backstage and on-call calls need the same sentence, not
just this page.
- `ProblemStory` in `@checkstack/problems-common`:
  `{ headline: Text, trend?: "worse"|"same"|"better", findings: FindingGroup[], links: ProblemLink[] }`
- `Text = { key: string; params?: Record<string, string|number>; default: string }` (English default +
  message key + params). Reuse the existing `MessageRef`/`useText` shape if it already fits.
- `FindingGroup = { symptom: Text, items: { label: Text, context?: Text, facts: Fact[], state: "failing"|"new"|"recovered"|"ok" }[] }`
  `Fact = { field: Text, expected?: string, then?: string, now?: string }` (then/now gives the inline delta "246 s -> 786 s").
- `ProblemLink = { kind: Text, label: string, href: string, resourceType, resourceId }` - page hides
  links the caller cannot read (gated reads rule).
- ADDITIVE: new optional field on stored evidence; no rewrite of v1 rows (data never breaks). Kinds or
  old rows without a story get a default built from title + summary that never shows a raw id.
- Size caps: max groups/items/facts, like today's evidence limits.

## 3. Health-check story
- Evidence built from `explainRun`: collector label, instance name via `describeInstance`
  (e.g. `up{job="centrifugo"}`), plus the check's subject (stream/system name) as context.
- Grouping: by symptom, then signature (collector type + set of failed fields); merge only on exact
  rule + identical item set (C's over-merge guard). Healthy items fold into "1 item OK".
- Symptom phrase: new optional `x-symptom` result-field annotation next to `x-chart-label`
  (B), carrying a short failure phrase (A's `whenFailing`): e.g. "stopped receiving samples".
  Untagged collectors fall back to `explainRun`'s existing headline.
- Headline example: "4 of 5 Centrifugo metrics stopped reporting" + trend.
- "When it opened" vs "Now": ONE list with per-item state chip and then->now delta (all three).

## 4. One display-name contract for every plugin-defined id (all three)
- Definitions declare `label: Text` (most already do).
- `@checkstack/frontend-api`: `DisplayNameRegistry` keyed by namespace (collector, strategy, problemKind,
  automationTrigger, automationAction, artifactType, notificationStrategy, widgetType, dataSource,
  resourceType, accessRule, authProvider, secretsBackend, satelliteCapability, homeSection,
  resultField...). Owning plugins register a batch resolver per namespace (dependency direction kept).
  One deduplicated query per namespace, never per row.
- `@checkstack/ui`: `<DefinitionName namespace id saved? />` + `useDefinitionName`. Order: saved/stored
  label -> registry -> "Unknown {noun}" (A + B; C's humanized-id fallback rejected because it is still
  derived from the raw id). Raw id only in a tooltip / Technical details, never via `split(".")`.
- Stored history records freeze the resolved label when written (C).
- Real instance ids (job, pod, trace, client) are data, not leaks - unchanged.

## 5. Page IA (mobile first)
1. Header: title, state badge, subject chips (system / check / stream), duration.
2. Headline card: story headline + trend + up to 3 facts.
3. Action bar: "Take it" (assign self) / responder, primary next step from the kind ("Open check",
   "Open stream"), overflow (link incident, silence/mute where supported). Sticky bottom on phones.
4. Findings: grouped story, collapsed groups with item chips; expand to items and facts.
5. Where to look: gated links.
6. Timeline (last 5 events) and earlier occurrences, collapsed.
7. Technical details (collapsed): raw ids, JSON evidence, existing per-kind `ProblemEvidenceSlot`
   renderers, run links, recovery rule.
Desktop: two columns - main (2-5), side (responder, lifecycle, links, timeline).

## 6. Leak inventory to fix (union of A/B/C, builders must re-grep)
Collectors: HealthCheckProblemEvidence.tsx:72, AutoChartGrid.tsx:204/277, run-viewer.logic.ts:81.
Strategies: HealthCheckList.tsx:122, HealthCheckEditorPage.tsx:1015. Result field paths:
schema-parser.ts, baseline.logic.ts, tile-model.logic.ts. Problem fallback table raw keys.
Automation: EventCheckDialog.tsx:231, RunDetailPage.tsx:288/381, action-leaf-cards.tsx:440,
use-run-names, TemplatesPanel.tsx:154, TriggersEditor.tsx:377, artifact types, outcomes, automation
problem evidence. Auth: TeamResourceGrantsEditor, ResourceField.logic, team-page.logic (split),
RoleEditorPage.tsx:500/535, LinkRequestsTab, capability title fallback. Notifications:
deliveryAttemptsFilter.logic.ts:105. Logs: LogEventRow pattern id. Secrets: secretsDisplay.logic.
Dashboards: widget/data-source "not installed". Home sections. Satellite strategy readiness.
CacheRuntimePanel owner ids.
Grouping elsewhere: chart tiles by collector type, triggers/templates by owning plugin, resource
pickers by type.

## 7. Guards
- Extend the existing `checkstack/no-raw-id-display` lint rule: flag `IdText`/`.split(".")`/`?? xId`
  used as a label on definition-id properties; allowlist entries need a reason.
- Registry conformance test: every collector, strategy, kind, trigger, action, notification strategy,
  widget, data source, resource type, result field has a label != its id; every multi-instance
  collector has `describeInstance`.
- Render test: every `ProblemEvidenceSlot` renderer and story renderer shows no `<pluginId>.<slug>` text.
- E2E id-leak scanner flags visible `<loadedPluginId>.<slug>` text outside Technical details.

## 8. Scope
All of the above is 1.0. Later: user-named collector entries in the check editor; story for kinds
outside core if any third-party appears.

---
# FINAL DECISIONS after A/B/C review (these override sections above)

R1. Stored text: do NOT reuse `Text`/`MessageRef` (definitions keep them). Add in `@checkstack/common`
    zod `StoredTextSchema = { key: string, default: string, params?: Record<string, string|number> }`,
    type `StoredText`, helper `toStoredText({ ref: MessageRef, params? })`, and `resolveStoredText()`.
    Extend `useText()` to accept StoredText (1.0: fill `{param}` into `default`). (A+B; C's {text,...} shape not taken.)
R2. Story storage is PLATFORM-OWNED: `story` is a top-level optional arg of the problems `report()`
    contract. problems-backend validates it with `ProblemStorySchema` and stores it in its own
    nullable jsonb columns `story_at_open`, `story_latest`, `story_at_close` (new append-only migration).
    Recomputed on EVERY report/update and at close. Old rows = null -> default story. Page and
    notifications read `story_latest` while open, `story_at_close` once closed. (C+B+A)
R3. Stable ids + pure diff: every FindingGroup and item has a stable `id`; Fact stores only its current
    `value` (+ expected). A pure, unit-tested `diffStories({ atOpen, later })` in problems-common derives
    then->now, item state (failing/new/recovered/ok) and `trend`. problems-backend runs it on each update
    and stores the resulting `trend` so notifications/AI get it without diffing; the page uses the same
    function for the per-item deltas. (C, plus B's "consumers don't diff")
R4. ProblemLink stores only `{ namespace, kindId, label: StoredText, resourceType, resourceId }` -
    no href. href, current name and read-access resolved at page load in ONE batched lookup; unreadable
    links hidden. (C+B)
R5. Kinds without a story with findings: the kind's ProblemEvidenceSlot renderer fills the Findings
    position (as today, minus raw ids); labelled table only if there is no renderer. Renderer moves to
    Technical details only for kinds that ship a story. 1.0 ships stories for health-check; every other
    in-tree renderer must still pass the no-raw-id render test. (A+B)
Nits adopted: each DisplayName namespace registers its own noun ("check item"); "Unknown {noun}"
numbers duplicates ("#2"); skeleton while a name lookup loads (never flash "Unknown"); headline subject
comes from the check/stream/system name, never guessed; "Silence" only where the kind supports muting.
R6 (user, overrides all): display names for plugin-defined ids are REQUIRED in every interface and
    schema (no `?`, no `.optional()`, no default-to-id). A plugin that omits one fails typecheck.
    Breaking is allowed (major bump + BREAKING CHANGES note). "Unknown {noun}" is only for ids whose
    definition no longer exists (uninstalled plugin, stale stored data). Persisted data must survive.
R7 (user, overrides R5's 1.0 scope): EVERY in-tree problem kind ships a story in 1.0 - health check,
    anomaly, automation, gitops, logstream, metricstream, queue, satellite, script-packages, slo,
    telemetry, tracestream, integration-webhook. Each owning backend passes `story` to report() with a
    plain headline, grouped findings with named items, and links. R5's renderer-in-Findings fallback
    remains only for problems without a stored story (old rows from before the upgrade).
