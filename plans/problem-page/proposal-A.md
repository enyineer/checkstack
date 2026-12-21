# Proposal A: "Diagnosis first" problem page + one display-name contract

## 1. Diagnosis: why the page is hard to read

1. **Raw ids are used as labels.** `HealthCheckProblemEvidence.tsx:72` renders `<IdText value={row.collectorId} />`. The frozen evidence (`HealthCheckProblemCollectorSchema`, `core/healthcheck-common/src/problems.ts`) stores only `id` + `collectorId`, so the renderer has nothing better to show. Meanwhile the platform already knows the good names: the collector `label` (`"Metric window"`, typed `Text`) and `describeInstance()` (`up{job="centrifugo"}`), and it combines them in `collectorItemLabels` (`run-explanation.ts`). The problem reporter (`problem-reporter.ts` `collectorEvidence`) just never calls them.
2. **Five identical rows, no grouping.** Four items fail the same way ("no sample for ~4 min, last value 0"). The page prints the same two lines four times with slightly different numbers, and the user has to spot the pattern themselves. The real issue is "the scrape targets stopped reporting". The page never says that.
3. **No headline.** The Status card opens with "It is failing now." and then shows `problem.summary`. That summary is `summarizeRunFailure` (the first failed assertion of one item, "Time since last sample should be less than 180 s, but was 786 s"). It is a symptom of one item, presented as if it were the whole problem.
4. **"Then" and "now" are two full copies.** `EvidenceCard` renders the whole renderer twice (open, latest). On a phone they stack, so "Now" sits below a screen of "When it opened". The user cannot compare an item across moments, and the first thing they see is the stale moment.
5. **The status card mixes facts and actions.** Duration, the responder control and the recovery policy share one `dl`. "Recovery time: 2m healthy before it closes" is config that a 2am responder does not need first.
6. **Fallback table leaks keys.** Kinds without a renderer fall back to `flattenEvidence` (`problem-display.logic.ts:168`), which prints raw JSON paths such as `collectors.0.collectorId`.

## 2. Information architecture

Top to bottom. Each block answers one question.

| # | Block | 2am responder on a phone | Power user |
|---|---|---|---|
| A | **Header**: state pill, severity, system (link), opened Xm ago | Is it still happening? How bad is it? Where is it? | Same |
| B | **Diagnosis**: one headline sentence + up to 3 facts | What is actually wrong? | Same |
| C | **Primary actions**: Take it / Open check / contributor links | What do I do next? | Same |
| D | **Affected items**: grouped, compared now vs at open | Which parts are broken, and is it getting better? | Expand a group to see per-item assertion detail |
| E | **Timeline** (collapsed to the last 3 events) | Did it flap? Did someone ack? | Full log |
| F | **Details** disclosure: recovery policy, flap stats, muted-by, kind, problem id, run link, technical ids | Hidden | All the raw context, including technical ids via `IdText` |
| G | **Linked** + **Earlier occurrences** | Is it recurring? | Same |

Progressive disclosure:
- Visible by default: A, B, C, the failing groups in D (each collapsed to one line), and the last 3 timeline events.
- Behind expand: the per-item assertion list, recovered items ("1 item OK"), the full timeline, and F.
- Technical ids (`metricstream.metric-window`, entry ids, the problem id) appear ONLY in F, labelled as such and rendered via `IdText kind="technical"`. They never appear as a label.

## 3. The headline (the "real issue")

Example: **"4 of 5 metrics on Centrifugo & scrape targets stopped receiving samples"**, with the facts "Last sample 4 min ago (limit 3 min)" and "Value 0, expected 1".

**Who composes it.** The evidence contributor, on the frontend, so it can be translated later and it works for every kind:

```ts
// problems-common/slots.ts: defineProblemEvidenceRenderer gains
diagnose?: (input: { evidence: TEvidence; t: TextResolver }) => ProblemDiagnosis;

interface ProblemDiagnosis {
  headline: string;            // composed from MessageRefs via the resolver
  facts?: Array<{ label: string; value: string }>;  // max 3
  links?: Array<{ label: string; href: string }>;   // "Open stream", "Open check"
}
```

The page renders `diagnose(latest ?? open)`. A kind with no `diagnose` falls back to `problem.summary`, and then to `kindLabel`. `problem.summary` (backend, plain string) stays the text that notifications use.

**How healthcheck builds it generically:** `failingItems / totalItems` + the item-type plural label + the most common failure "signature". To make the phrase meaningful, extend the collector **result contract field** with an optional `whenFailing: Text`. For example, metric-window `secondsSinceLastSample` gets `"stopped receiving samples"`, HTTP `statusCode` gets `"returned an error status"`, and TLS `daysRemaining` gets `"certificate expires soon"`. If no field declares it, the headline falls back to "<n> of <m> <items> failing: <assertion label> <humanized rule>". Every collector plugin owns its own phrases. The platform composes them and stays generic.

## 4. Evidence presentation

**Freeze names with the evidence** (the structural fix for this page). Add optional fields to `HealthCheckProblemCollectorSchema`. They are additive, so the evidence schema stays v1 and old rows still parse:

```ts
label: TextDtoSchema.optional(),        // collector label as {key, default}
instanceLabel: z.string().optional(),   // describeInstance(): up{job="centrifugo"}
name: z.string().optional(),            // user-given item name (see below)
failures: z.array(z.object({ field: z.string(), fieldLabel: TextDtoSchema,
  rule: z.string(), expected: z.string().nullable(), actual: z.string().nullable(),
  whenFailing: TextDtoSchema.optional() })).max(20).optional(),
```

`problem-reporter.ts` fills them through the healthcheck collector registry and reuses `collectorItemLabels` (the same naming the run viewer uses). `failedAssertions` (string lines) stays as the fallback for old evidence.

**Fallback chain for an item's name** (never a raw id): user `name` → frozen `instanceLabel` → frozen `label` → the live collector `displayName` from the frontend registry (an old row, plugin still installed) → "Check item #n" with the id in Details.

**User-given item name.** Add an optional `name` (≤ 80 chars) to `CollectorConfigEntrySchema`, editable in the check editor ("Name this item, e.g. Centrifugo target"). This is additive config, so no migration is needed. It turns `up{job="centrifugo"}` into words the team chose. Not required, because `describeInstance` already makes the item distinguishable.

**Grouping and dedup.**
1. Partition items into **Failing** and **OK**. OK items collapse into one line: "1 item OK".
2. Group the failing items by **signature**: collector type + the set of failed fields. Each group gets one header row: "Metric window · 4 items · stopped receiving samples". Under it is one chip per item (its name). The shared facts appear once as ranges, e.g. "Last sample 241–246 s ago (limit 180 s) · value 0 (expected 1)".
3. Expanding a group lists each item with its exact assertion lines. This is the power-user view.

**Then vs now.** Replace the two stacked panels with ONE grouped list. Each item row carries a trend marker that compares it with the open snapshot: `still failing`, `new since open`, `recovered`, `worse/better` (a numeric actual that moved). A segmented control "Now | When it opened" (on closed problems: "When it closed | When it opened") switches the whole list. "Now" is the default because the responder cares about the present. On desktop ≥ md, the expanded group shows a two-column "At open → Now" table per item.

## 5. Display names: one platform-wide contract

### Inventory of plugin-defined ids that reach the UI today (grep, not exhaustive)

| Id kind | Leak | Where |
|---|---|---|
| HC collector id | `IdText` as the row label | `healthcheck-frontend/src/problems/HealthCheckProblemEvidence.tsx:72` |
| HC collector id | `split(".").pop()` as the chart group title, raw id in hover | `healthcheck-frontend/src/auto-charts/AutoChartGrid.tsx:204,277` |
| HC collector id | `split(".").pop()` fallback | `healthcheck-frontend/src/components/run-viewer.logic.ts:81` |
| HC strategy / collector id | Raw id in "not installed" messages | `healthcheck-frontend/src/components/editor/editor-sections.logic.ts:118,132` |
| HC result field path | `split(".").at(-1)` | `auto-charts/baseline.logic.ts:180`, `tile-model.logic.ts:307`, `schema-parser.ts:219` |
| Automation trigger id | `IdText` as the Select option label | `automation-frontend/src/components/EventCheckDialog.tsx:231` |
| Automation trigger event id, run id | Raw values in the evidence table | `automation-frontend/src/problem-evidence.tsx:20-23` |
| Plugin id (owner) | `IdText` badge on templates and triggers | `automation-frontend/src/pages/TemplatesPanel.tsx:154`, `editor/TriggersEditor.tsx:377` |
| Automation action qualified id | Shown beside `displayName` | `automation-frontend/src/editor/action-leaf-cards.tsx:440` (acceptable as a technical hint, move to tooltip) |
| Artifact type id | `split` + humanize fallback | `automation-frontend/src/pages/artifacts.logic.ts:136` |
| Resource type (`plugin.noun`) | `split(".").at(-1)` humanized | `auth-frontend/src/components/TeamResourceGrantsEditor.tsx:30`, `ResourceField.logic.ts:45`, `lib/team-page.logic.ts:79` |
| Auth provider (strategy) id | `IdText` "provider: account" | `auth-frontend/src/components/LinkRequestsTab.tsx:145` |
| Dashboard data source id | Raw id in "not installed" | `dashboards-frontend/src/components/PanelEditor.tsx:247`, `QueryChain.tsx:142` |
| Problem evidence keys | Raw JSON paths in the fallback table | `problems-frontend/src/logic/problem-display.logic.ts:168` |
| Plugin id | `IdText` in the cache panel | `cache-frontend/src/components/CacheRuntimePanel.tsx:84` (admin tooling, acceptable as technical) |

The pattern: almost every definition already declares a human `label`/`displayName` (often `Text`, see `core/common/src/text.ts`: `Text = string | MessageRef`, `resolveText`, `useText`). Leaks happen in three places: **(a)** a stored snapshot kept only the id, **(b)** a DTO sends a pre-resolved `string`, or nothing, and the frontend falls back to the id, **(c)** `IdText` is used as the escape hatch for something that has a name.

### The contract

1. **Declare (backend definition, owning plugin):** every registrable definition carries `label: Text` (and `pluralLabel?: Text` where it is counted). This already holds for collectors, strategies, problem kinds and automation actions. Make it required on the remaining registries: triggers, artifact types, data sources, resource types (`resourceType(meta, noun, { label })`), satellite capabilities, notification and auth strategies, widget types.
2. **Transport:** DTOs carry `label: TextDto` (`{ key, default }`, zod `TextDtoSchema` in `@checkstack/common`) instead of a pre-resolved string. The frontend resolves with `useText()`, so a translation catalog plugs in later without changing any contract.
3. **Snapshots:** any persisted record that names a definition (problem evidence, run history, audit) freezes `TextDto` next to the id, so the name survives plugin removal.
4. **Resolve (frontend, generic):** `@checkstack/frontend-api` defines a **`DefinitionLabelResolverSlot`/registry**: `registerDefinitionLabels({ namespace: "healthcheck.collector", useLabels: () => Map<id, Text> })`. The owning domain plugin contributes it (healthcheck-frontend from `getCollectors`, auth-frontend from `getResourceKinds`, and so on), so the platform imports no domain package. Consumers call `useDefinitionLabel({ namespace, id, frozen? })` or render `<DefinitionName namespace id frozen? />`.
5. **Fallback** (in `DefinitionName`): frozen `TextDto` → live registry → "Unknown <namespace noun>" (the namespace registers its own noun, e.g. "check item") with the raw id ONLY in a tooltip/`IdText kind="technical"`. Never `split(".")`.

### Guards (repo-wide, per the "guard tests for found bugs" rule)

- **Lint (extend `scripts/eslint-rules/no-raw-id-display.mjs`):** flag (1) `IdText`/JSX text whose expression ends in a definition-id property (`/(collector|strategy|trigger|action|kind|provider|sourceType|widgetType|dataSource|ownerPlugin|capability|qualified)Id$|resourceType$/`) unless `kind="technical"`, and (2) `.split(".")` on such identifiers in `*-frontend` code. Add a `no-raw-id-display.test.ts` case for each.
- **E2E (`idLeakScan` fixture):** besides UUIDs, flag visible text matching `^<pluginId>\.[a-z0-9-]+$` for any loaded plugin id (the e2e build exposes the plugin registry ids). Exempt `data-id-display="technical"` only.
- **Unit:** each `defineProblemEvidenceRenderer` story/test renders a fixture with only ids (old evidence) and asserts no `\w+\.\w+-\w+` label text.

### Grouping elsewhere (from the inventory)

- AutoChartGrid: group tiles by collector type label, with the instance name (`describeInstance`/user name) as the sub-title, not `#2`.
- Automation trigger picker and templates: group options under the owning plugin's display name. Drop the `ownerPluginId` badge.
- Team grants / resource pickers: group by resource-type label from `getResourceKinds`.

## 6. Actions and placement

- **Header right:** `Take it` (assign self; becomes "You're on it / Hand over"), then the existing `ProblemActionsSlot` (Open incident, Follow) in an overflow on mobile.
- **Under the diagnosis (primary row, max 2 buttons on mobile):** `Open check` (healthcheck history at the open run) and contributor links from `diagnose().links` (metricstream: "Open stream" for the check's stream). Gate each on the caller's read access. Hide it, never disable it, when the caller cannot read the target.
- **Per group (expanded):** "Open in run" deep link (manage-gated, hidden otherwise).
- **Details:** "Mute notifications" when the kind supports muting, plus copy problem id.

## 7. Mobile layout (phone)

```
┌───────────────────────────────┐
│ ● Failing  Warning  · 10m      │  header pill row
│ Centrifugo & scrape targets    │  title (check) 
│ on Schwifty                    │  system link
├───────────────────────────────┤
│ 4 of 5 metrics stopped         │  DIAGNOSIS (bg-card)
│ receiving samples              │
│ Last sample 4 min ago (≤3 min) │  facts
│ Value 0 · expected 1           │
│ [ Take it ]  [ Open check ]    │  primary actions
│ Nobody is on it yet            │
├───────────────────────────────┤
│ Affected items   [Now|Opened]  │
│ ▸ Metric window · 4 failing    │  group (collapsed)
│   up{job="centrifugo"} ·       │  item chips
│   up{job="node"} · +2          │
│   still failing since open     │  trend
│ ✓ 1 item OK                    │
├───────────────────────────────┤
│ Timeline (last 3)   Show all ▸ │
├───────────────────────────────┤
│ ▸ Details                      │  recovery, flap, ids
│ ▸ Earlier occurrences (2)      │
└───────────────────────────────┘
```

Expanded group:
```
▾ Metric window · 4 failing
  up{job="centrifugo"}        still failing
    Time since last sample  246 s  (< 180 s)
    Last value              0      (= 1)
  up{job="node"}              still failing
    ...
```

**Desktop (≥ lg):** two columns. The left column (2/3) holds the diagnosis, then the affected items (the expanded group shows an "At open | Now" table). The right rail (1/3, sticky) holds the responder card, primary actions, the Details facts (duration, recovery, flapping, muted), Linked and Earlier occurrences. The timeline sits full width below. Every card is `bg-card`.

## 8. Scope and risks

**1.0 (buildable in one pass):**
1. Shared `TextDtoSchema` + `DefinitionLabel` registry/`<DefinitionName>` in `frontend-api`. Healthcheck (collector, strategy), automation (trigger, artifact type), auth (resource type, auth strategy) and dashboards (data source) contribute resolvers. Fix every inventory leak.
2. HC evidence: freeze `label`, `instanceLabel`, structured `failures` (additive, v1). Reporter reuses `collectorItemLabels`.
3. `diagnose()` on the evidence renderer. Healthcheck implements signature grouping and the headline, plus `whenFailing` on metric-window and HTTP fields.
4. Problem page re-layout: diagnosis, grouped items with a Now/Opened toggle, Details disclosure, desktop rail.
5. Lint + E2E guards. Fallback table renders humanized keys only inside Details.

**Later:** user item `name` in the editor (if 1.0 is tight), `whenFailing` phrases for the remaining collectors, `diagnose()` for every other kind (anomaly, logstream, SLO...), and a real translation provider.

**Risks:**
- Old evidence has no labels. The live registry fallback covers it while the plugin is installed. Otherwise the page shows "Unknown check item" (accepted).
- `describeInstance` for metric-window returns PromQL-ish selectors. These are still technical, but correct and distinguishable. The user `name` is the real fix.
- The signature grouping heuristic can merge items that fail on the same field for different reasons. Mitigate by keying on (collector type, failed field set, severity) and always letting the user expand to see each item.
- The E2E plugin-id regex may hit legit text like `example.com`. Mitigate by matching only loaded plugin ids as the prefix.
- Evidence size: structured `failures` ≤ 20 per item × 50 items. The cap already exists, so keep one-line strings.
