# Proposal B - Problem page: "one sentence, then the proof"

Angle: the responder's 30-second triage on a phone. What broke, how bad, since when, better or worse, who is on it, what next.

## 1. Diagnosis (what makes the current page hard)

1. **No headline in the user's terms.** The page's top line is `problemLifecycleLine` ("It is failing now.") and the "summary" is `summarizeRunFailure` (`core/healthcheck-backend/src/run-failure-summary.ts`), which returns the first collector's `_assertionFailed` text with no item name: "Assertion failed: Time since last sample should be less than 180 s, but was 786 s". Of WHAT? The page never says.
2. **Raw ids leak because the evidence keeps ids and drops the names.** `HealthCheckProblemCollectorSchema` (`core/healthcheck-common/src/problems.ts`) stores `collectorId` but no label. `HealthCheckProblemEvidence.tsx:72` then renders `<IdText value={row.collectorId} />`, so five rows read `metricstream.metric-window`. The platform already knows better: `CollectorStrategy.describeInstance` (the metric-window collector returns `up{job="centrifugo"}`), and `collectorItemLabels` / `explainRun` in `core/healthcheck-common/src/run-explanation.ts` already build unique item names and a headline. The problem reporter (`problem-reporter.ts` `collectorEvidence`) simply does not use them.
3. **Then-vs-now is two full copies.** `EvidenceCard` renders the whole renderer twice ("When it opened", "Now"). On a phone that is two screens of near-identical text; the reader has to diff them by eye to learn "better or worse".
4. **Assertions are strings, not facts.** `failedAssertions: string[]` cannot be grouped, compared (246 s at open vs 786 s now), or summarized ("4 of 5 metrics stopped reporting").
5. **No grouping.** A passing collector gets its own row; two assertions about the same symptom ("Last value should be 1" + "Time since last sample") are siblings with no hierarchy; the same symptom across four instances is repeated four times.
6. **Status card mixes triage and configuration.** "Recovery time: 2m healthy before it closes" is a power-user rule, given the same weight as "Responder".
7. **Actions are scattered.** "Assign responder" sits in a definition list; slot actions (incident, page on-call) are in the header; "open the check" or "open the stream" does not exist at all.

## 2. Information architecture (top to bottom)

| # | Section | Responder at 2am asks | Power user gets | Default |
|---|---|---|---|---|
| 1 | **Header**: title, state pill, severity, system - env link | Is it still on? | - | visible |
| 2 | **Headline card** ("What's wrong") | What broke, how bad, since when, worse or better, who is on it | subject chips link to check / stream | visible |
| 3 | **Next steps bar** | What do I do now? | overflow: copy link, ids | visible, sticky on mobile |
| 4 | **What's failing** (kind evidence, grouped) | Which parts, by how much | per-rule expected/actual, open-time values, run link | failing groups open, passing collapsed |
| 5 | **Story** (timeline, merged lifecycle) | What happened so far, did anyone act | full event list | last 5 events, "Show all" |
| 6 | **Details** disclosure | - | recovery rule, flapping, muted-by, earlier occurrences, linked items, raw evidence JSON, ids | collapsed |

Rule: sections 1-3 must fit the first phone screen. Everything that answers "how is this configured" moves into Details.

## 3. The headline - who composes it

Add a **headline** to the problem, composed by the OWNING kind at report time (the only place that knows the domain), stored with the problem, refreshed on every report:

```ts
// problems-common: on the report payload and ProblemDetail
headline: PersistedTextSchema   // { key, default, params? }  (i18n-ready, see 5)
subject:  z.array(LabeledRefSchema).max(4) // "Centrifugo & scrape targets", "Schwifty"
trend?:   z.enum(["worse", "same", "better"]) // vs evidenceAtOpen, kind-computed
```

`problems-backend` stays generic: it stores and serves the fields, the page renders them. Kinds without a headline fall back to the kind label + `summary` (today's behaviour) - never empty.

Health-check composition (healthcheck-backend, reusing `explainRun`):

1. Item names from `collectorItemLabels` (instance name, else collector label, numbered on clash).
2. **Symptoms**: collectors annotate result fields with an optional `x-symptom` (closed vocabulary owned by `healthcheck-backend-api`: `stale`, `down`, `slow`, `errors`, `capacity`, `expiring`, `mismatch`), next to the existing `x-chart-label`. Metric window: `secondsSinceLastSample` and `sampleCount` -> `stale`, `lastValue` -> `mismatch` (or `down` for an `up` style check). Each symptom has a message in `healthcheck-common` ("{count} of {total} {noun} stopped reporting", "{item} is down", ...).
3. Headline = dominant symptom over failing items: **"4 of 5 metrics stopped reporting"**; single item: **"`up{job="centrifugo"}` stopped reporting 13 min ago"**. No symptom annotations -> today's `explainRun` headline, which already names the item ("`up{...}`: Time since last sample ... (and 3 more failing rules)").
4. Trend: per failing rule compare `actual` at open vs latest against the threshold direction; any further from passing -> worse; all closer -> better.

## 4. Evidence presentation

Evidence v2 (versioned, with a v1 -> v2 migration so stored problems survive):

```ts
items: [{
  entryId, collectorId,
  collectorLabel: string,      // frozen at report time ("Metric window")
  instanceLabel?: string,      // describeInstance ("up{job=\"centrifugo\"}")
  ok: boolean, error: string | null,
  failures: [{ fieldLabel, operator, expected, actual, unit?, symptom?, text }],
}]
```

Old v1 rows: `collectorLabel` resolved at read time through the collector registry (see 5); `failures` built from the old strings with only `text`.

Grouping on the page (renderer in healthcheck-frontend):

- **Group by symptom first, then by item.** "Stopped reporting (4)" lists the four metrics, each one line: `up{job="centrifugo"}  last sample 13 min ago - limit 3 min  ↑ worse`. Secondary failed rules on the same item (Last value 0, expected 1) sit indented under it, not as peers - they are consequences.
- Failures without a symptom group under the item name.
- **Passing items collapse** into "1 passing" (expand to see).
- **Then vs now inline**, not two panels: each failure shows the current actual, and "was 246 s when it opened" as a muted second line or a `246 s -> 786 s` delta. Closed problems show "at open -> at close". One copy of the list, the comparison where it matters.
- Item rows link to the run (`open run`) and the chart for that instance; the group header links to the check.
- Collector label (e.g. "Metric window") is a small caption under the instance name only when instance names come from different collector types; same-type groups state it once in the group header.

Generic kinds keep the table fallback, but with labelled keys (see 5) instead of raw JSON keys.

## 5. Display names - the structural fix (covers ALL plugin-defined ids)

### Inventory: where plugin ids reach the UI today

| Id type | Leak (file:line) |
|---|---|
| Health-check collector | `healthcheck-frontend/src/problems/HealthCheckProblemEvidence.tsx:72` (`IdText collectorId`); `auto-charts/AutoChartGrid.tsx:204` (`collectorId.split(".").pop()` -> "metric-window", plus `#2`) and `:277` (hover title `collectorId · instanceKey`); `components/run-viewer.logic.ts:81` (fallback `split(".").pop()`) |
| Assertion / result field paths | `auto-charts/schema-parser.ts:219`, `baseline.logic.ts:180`, `tile-model.logic.ts:307` (`fieldPath.split(".")`); problem evidence `failedAssertions` fallback `[field, jsonPath, operator]` in `problem-reporter.ts:142` |
| Problem kind | generic evidence table renders raw evidence keys (`ProblemPage.tsx` `flattenEvidence`) |
| Automation trigger | `automation-frontend/src/components/EventCheckDialog.tsx:231` (`IdText triggerId`) |
| Automation action | `pages/RunDetailPage.tsx:288,381` (`IdText actionId`); `editor/action-leaf-cards.tsx:440` (label + qualified id) |
| Automation artifact type | `pages/artifacts.logic.ts:136` (humanizes last segment on miss) |
| Automation outcome | `editor/OutcomeConditionCard.tsx:85`, `outcomes.logic.ts:567,713` (`label ?? outcome.id`) |
| Owning plugin id | `pages/TemplatesPanel.tsx:154`, `editor/TriggersEditor.tsx:377` (`IdText ownerPluginId`); `cache-frontend/CacheRuntimePanel.tsx:84` |
| Resource type | `auth-frontend/ResourceField.logic.ts:45`, `TeamResourceGrantsEditor.tsx:30`, `lib/team-page.logic.ts:79` (`split(".").at(-1)` -> "system") |
| Access rule / capability | `auth-frontend/RoleEditorPage.tsx:500,535` (`IdText ruleId`); `lib/capability-registry.ts:56`, `access/role-preview.logic.ts:69,173` (`title ?? id`) |
| Dashboard widget / data source | `dashboards-frontend/hooks/widgets.ts:34` (`title ?? extension.id`); `PanelEditor.tsx:247` (`IdText dataSourceId`) |
| Home section | `frontend/src/shell/home-sections.logic.ts:84` (`title ?? section.id`) |
| Satellite strategy readiness | `satellite-frontend/lib/strategy-readiness.ts:24` (`label ?? id`) |
| Secrets backend | `secrets-frontend/components/secretsDisplay.logic.ts:17`, `backendSetup.logic.ts:164` (`label ?? backendId`) |
| Auth provider | `auth-frontend/LinkRequestsTab.tsx:145` (`providerId: accountId`) |
| Paging-sync provider service | `oncall-frontend/pages/PagingSyncPage.tsx:279` (external id, acceptable as data) |

Out of scope (legitimate data ids, not definitions): job ids, pod ids, trace ids, OAuth client ids, application ids, script advisory ids with title fallback, voice flow node keys.

### The contract: one mechanism

Labels already exist on every definition (`Text` = string | `MessageRef` in `core/common/src/text.ts`; `registryMetaDtoSchema.label`; `ProblemKindInput.label`). The bug is that references to definitions travel without them and frontends improvise. Fix it at two points:

1. **`@checkstack/common`: a "definition ref" is never a bare string on the wire.** `LabeledRefSchema = { id, label }` where `label` is the resolved `Text` (and `PersistedTextSchema = { key, default, params? }` for stored text, so a translation provider can re-resolve `key` later). Any DTO or stored evidence that names a collector, strategy, kind, trigger, action, artifact type, widget, resource type, capability, provider or backend carries a `LabeledRef`, frozen at write time for stored data (so a removed plugin still reads by name).
2. **`@checkstack/frontend-api`: `DisplayNameRegistry`** - a platform registry keyed by *namespace* (`"healthcheck.collector"`, `"automation.action"`, `"auth.resourceType"`, ...). The OWNING plugin registers a resolver for its namespace from its frontend (fed by the list endpoint it already has: `getCollectors`, action types, capability catalog...). Consumers call `useDisplayName({ ns, id, frozen? })` -> `{ label, known }`. Dependency direction holds: frontend-api defines the registry; domain plugins contribute; the problems page never imports healthcheck.
3. **`@checkstack/ui`: `<DefinitionName ns id frozen />`** renders `label`. Resolution order: live registry label -> frozen label -> **"Unknown {noun}"** (noun from the namespace's own registration) with the raw id ONLY in a tooltip / copy button. A raw qualified id is never the visible label. `IdText` stays for real data ids only.

Delete every `split(".").pop()` / `?? id` fallback in the inventory in favour of `DefinitionName` / `useDisplayName`.

### Guards

- **Render guard** (`scripts/check-no-raw-ids.test.ts`): a repo scan failing on `IdText value={...(collectorId|strategyId|kindId|triggerId|actionId|ownerPluginId|resourceType|capabilityId|dataSourceId)}`, and on `split(".").pop()` / `.at(-1)` over those names, in `*-frontend/src`. Allowlist file for justified exceptions.
- **Evidence renderer guard**: render every registered `ProblemEvidenceSlot` renderer with its kind's fixture (problems-common `test-fixtures.ts` gets one per kind) and assert no text node matches `/^[a-z][a-z0-9-]*\.[a-z][a-z0-9.-]+$/` (qualified id shape).
- **Definition guard** (backend conformance): every registered collector, strategy, problem kind, trigger, action, artifact type, widget type has a non-empty label that is not equal to its id or local id; every `allowMultiple` collector implements `describeInstance` (already enforced) and is checked to return a value for its fixture config.

## 6. Actions

- **Sticky bottom bar (mobile) / header right (desktop)**, max two buttons: **"I'm on it"** (sets responder to me; becomes "Hand over" once set) and the kind's **primary next step** (health check: "Open check"; metric stream kind: "Open stream"). The primary step comes from a new `ProblemNextStepsSlot` filled by the owning plugin, so the problems page stays generic.
- **Overflow (...)**: existing `ProblemActionsSlot` fillers (Open incident, Page on-call), Follow / mute notifications, Copy link, Assign someone else.
- Inline links inside evidence: per item "Open run", "Open chart", stream link in the subject chip.
- No "silence" invented here: muting is the follow mechanism plus maintenance windows (shown in Details as "Muted by ...").

## 7. Layout sketch

Phone (first screen = headline + actions):

```
┌──────────────────────────────────────┐
│ ● Failing · Error                    │
│ Centrifugo & scrape targets          │  <- check name (title)
│ Schwifty · prod · opened 13 min ago  │
├──────────────────────────────────────┤
│ 4 of 5 metrics stopped reporting     │  <- headline (kind-composed)
│ ↑ Getting worse  · since 06:21       │
│ Responder: nobody yet                │
├──────────────────────────────────────┤
│ WHAT'S FAILING                       │
│ Stopped reporting (4)            ▾   │
│  up{job="centrifugo"}                │
│   last sample 13 min ago (max 3 min) │
│   was 4 min at open          ↑ worse │
│   └ last value 0, expected 1         │
│  up{job="node"}           ...        │
│  (2 more)                    show ▸  │
│ 1 passing                        ▸   │
├──────────────────────────────────────┤
│ STORY                                │
│ 06:21 Opened (degraded)              │
│ 06:24 Escalated to unhealthy         │
│ 06:24 Notified 3 followers           │
│ Show all ▸                           │
├──────────────────────────────────────┤
│ Details ▸  recovery, flapping, ids,  │
│            earlier occurrences, raw  │
╞══════════════════════════════════════╡
│ [ I'm on it ]  [ Open check ]  [ … ] │  <- sticky
└──────────────────────────────────────┘
```

Desktop: two columns. Left (2/3): headline card, What's failing. Right (1/3, sticky): responder + actions, Story, Details. Same order in the DOM so keyboard and screen-reader order match the phone.

## 8. Scope and risks

**1.0 (buildable in one PR):**
- `LabeledRef` / `PersistedText` schemas; `DisplayNameRegistry` + `useDisplayName` + `DefinitionName`; registrations for collector, strategy, problem kind, automation trigger/action/artifact/outcome, resource type, capability, widget, secrets backend.
- Health-check evidence v2 (labels, instance names, structured failures) with a v1 migration; headline + trend from the reporter; `x-symptom` on metric-window, http, tcp, tls, jenkins collectors (others fall back to `explainRun` headline).
- Problem page re-layout (headline, grouped evidence with inline then/now, story, Details disclosure, sticky actions, `ProblemNextStepsSlot`).
- Fix every inventory leak; the three guards.
- Docs: problems page + collector authoring (`x-symptom`, `describeInstance`), display-name contract; docs-index regen; changesets.

**Later:** symptom annotations on the long tail of collectors; a translation provider resolving `key`s; sparkline of the failing field in the evidence row; AI "suggested next step"; cross-problem grouping ("3 problems on Schwifty share a cause").

**Risks:**
- Headline quality depends on symptom tagging; the fallback (`explainRun`) is already better than today, so no regression.
- Evidence v2 migration must handle every stored v1 row (data-never-breaks); test with v1 fixtures.
- `describeInstance` for metric-window yields PromQL-like text (`up{job="centrifugo"}`) - precise for power users, slightly technical for others. Mitigation: show the stream/target name as group context from the check's strategy config, and let users name collector entries (optional entry label, falls back to `describeInstance`) - small, high value; include if time allows.
- Registry resolvers fetch catalogs; resolve per namespace once (shared query), never per row (performance rule).
- Gated reads: subject chips and "Open check/stream" must hide when the caller cannot read them, never show empty.
