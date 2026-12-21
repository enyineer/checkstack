# Proposal C: Problem page from a stored "story", plus one display-name contract

Angle: the structural side. The problem page should stay domain-blind. Each problem kind writes a short, structured, human story when it reports. A single platform display-name mechanism keeps raw plugin ids out of every label.

## 1. Diagnosis

The platform already has the data. The problem page just doesn't use it.

- **The evidence throws away the names the run explanation already computes.** `core/healthcheck-backend/src/problem-reporter.ts` `collectorEvidence()` stores `collectorId: entry._collectorId` (for example `metricstream.metric-window`) and nothing else to identify the instance. Meanwhile `core/healthcheck-backend/src/run-explanation.ts` already resolves the collector label plus `describeInstance` (metric-window returns `up{job="centrifugo"}`, see `metric-window-collector.ts:705`) and numbers duplicates (`collectorItemLabels` in `healthcheck-common/src/run-explanation.ts`). The problem evidence was written before that existed and never adopted it. `HealthCheckProblemEvidence.tsx:72` then renders `<IdText value={row.collectorId} />`. Result: five identical monospace rows.
- **Assertion text is rebuilt by hand.** `collectorEvidence` builds lines from `outcome.message`, or from `field jsonPath operator value, got actual`. That path can leak raw field keys (`secondsSinceLastSample lt 180`). The run explanation already produces the line with field labels and the item name attached ("Time since last sample: 246 s, expected less than 180 s").
- **No synthesis.** The "Status" card shows `summary = evidence.failure` (`problem-reporter.ts:290`). That is the first failure of the run, so the page says one of four stale metrics is stale. Nothing says "4 of 5 metrics stopped reporting". The responder has to diff the rows by eye.
- **Then vs now duplicates everything.** `EvidenceCard` in `ProblemPage.tsx` renders two full evidence panels, stacked on a phone. The "Now" column repeats the same five rows below the fold. The only change is a number.
- **The generic fallback leaks too.** `flattenEvidence` (`problem-display.logic.ts:168`) prints raw JSON paths (`collectors.0.collectorId`) as labels for kinds without a renderer.
- **The order is wrong for the 2am question.** Lifecycle bookkeeping (Duration, Recovery time) comes before "what is broken". Actions sit in a header slot, and on mobile the responder control is buried in a `<dl>`.

## 2. Information architecture

Top to bottom, phone first:

| # | Section | 2am responder question | Power user question | Default |
|---|---------|------------------------|---------------------|---------|
| 1 | **Headline block**: state pill, severity, the one-sentence story, subject chips (system, environment, check), age | What is broken, where, and since when? | - | visible |
| 2 | **Primary actions**: Take it / Assign, Open incident, overflow menu | Who has it? Can I claim it? | - | visible, sticky on phone |
| 3 | **Findings**: grouped evidence, one row per group, with a then/now delta | Which things exactly, and is it getting better or worse? | - | visible, groups collapsed past 3 items |
| 4 | **Where to look**: links to the check run, stream, pattern or automation run, each gated | Where do I go to fix or see more? | - | visible |
| 5 | **Lifecycle**: duration, recovery rule, flapping, muted-by | When will it close by itself? | - | one summary line, expandable |
| 6 | **Timeline** | - | Exact sequence of events | collapsed (last 3 events shown) |
| 7 | **Earlier occurrences, linked items** | Has this happened before? | - | count chip, expandable |
| 8 | **Technical details** disclosure | - | Raw ids, kind id, dedupe key, raw evidence JSON at open, latest and close, the kind's custom renderer | collapsed, never by default |

The rule behind this order: anything with a raw id, raw JSON or a monospace string lives only in section 8.

## 3. The headline: who writes the story

**Decision:** the reporting plugin writes the story at report time, on the backend. It is stored with the evidence. The frontend only renders it.

Why the backend and not render time:
- The names need backend-only knowledge: `describeInstance`, `resolveInstanceText` (log pattern templates), result contracts and the field labels in them. The frontend has none of these for a stored run.
- A problem is a historical record. The collector, the stream or the plugin can be gone when someone reads the problem in three weeks. Frozen names survive that. This matches the "Data never breaks" rule: older stored evidence still renders, with the fallback below.
- Notifications, the AI tools, MCP `problems_getProblem` and the status page all reuse the same sentence. If the frontend composed it, each consumer would rebuild it differently.

**Contract (problems-common, platform-owned, domain-free).** Extend the report payload, which today carries `title`, `summary` and `evidence`, with a generic `story`:

```ts
// problems-common/src/story.ts
export const ProblemStorySchema = z.object({
  /** One plain sentence: the real issue. "4 of 5 Centrifugo metrics stopped reporting" */
  headline: StoredTextSchema,
  /** Grouped, labelled findings, worst first. Max 20 groups. */
  findings: z.array(z.object({
    id: z.string(),                       // stable across reports (then/now matching)
    status: z.enum(["failing", "warning", "ok"]),
    subject: StoredTextSchema,            // "No new samples" (group title)
    detail: StoredTextSchema.optional(),  // "for 4 min, expected under 3 min"
    items: z.array(z.object({             // members of the group
      id: z.string(),
      label: StoredTextSchema,            // "up{job=\"centrifugo\"}"
      value: z.string().optional(),       // "246 s"
      ref: EntityRefSchema.optional(),    // { type: "metricstream.stream", id } -> link + name
    })).max(50),
  })).max(20),
  /** Subject chips: the objects the problem is about. */
  subjects: z.array(EntityRefSchema).max(5),
});
/** Stored translatable text: English plus an optional key and params, so a later catalog can re-render it. */
export const StoredTextSchema = z.object({
  text: z.string().max(300),
  key: z.string().optional(),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});
```

`StoredText` is the persisted twin of `Text` / `MessageRef` (`core/common/src/text.ts`). It keeps the English rendering for 1.0, and the `key` plus `params` let a future translation catalog render it again. `MessageRef` has no params today. Add `defineMessages` support for `{param}` placeholders and a `formatText({ ref, params }) -> StoredText` helper in `@checkstack/common`.

The `story` is versioned through the kind's evidence `Versioned` (it sits inside the evidence envelope, so old rows migrate on read). `summary` becomes `story.headline.text`, so list views and notifications improve for free.

**The health-check story (healthcheck-backend):**
1. Run the same `explainRun` used for run detail. It gives items with distinguishing names and rules phrased with field labels.
2. Group the failing rules by rule key without the item (field, operator, expected value). Each group becomes one finding: "No new samples (expected under 3 min)", with items `up{job="centrifugo"}` 246 s, `...` 241 s.
3. Headline template, chosen by shape:
   - One item fails: "{item}: {rule clause}".
   - N of M items share one group: "{N} of {M} {itemNoun} {group verb}".
   - Mixed groups: "{N} rules failing across {K} {itemNoun}, worst: {first group}".

   The `itemNoun` comes from a new optional collector field `instanceNoun: Text` ("metric", "pattern", "URL"). The default is the collector label.
4. Put the check name and system in `subjects`. The headline doesn't repeat them because the chips show them.

**Other kinds.** Each kind supplies `story` from its reporter (anomaly: "Latency on Checkout is 4x its usual level"; log pattern: "“Player <*> was kicked” appeared 230 times in 5 min"; automation: "Automation ‘Rotate certs’ failed at step ‘Upload’"). A kind that sends no story gets a platform default: headline = report `title`, one finding from `summary`. That default is never worse than today.

A guard test in `problems-backend/registry.test.ts` warns when a registered kind's reporter produces no `story`. A conformance test calls every kind's test fixture (`test-fixtures.ts`) and checks that it produces a story.

## 4. Evidence presentation

- **Group by failure mode, not by collector type.** One finding = one failure mode. Its items are the instances that share it, labelled by `describeInstance`. Five rows of `metricstream.metric-window` become:
  - "No new samples for ~4 min, expected under 3 min": 4 metrics
  - "Last value 0, expected 1": 4 metrics (the same four)
  - "No samples in window": 1 metric
- **Merge groups with the same item set.** Groups whose items are identical merge into one finding with two detail lines: "4 metrics: no new samples for ~4 min and last value 0". This is the scrape-stopped signature, and it reads as one fact.
- **Passing items** collapse into "1 metric OK", shown only on expand.
- **Then vs now** is one list. Each finding carries a delta chip, computed in the frontend by matching `finding.id` between `evidenceAtOpen.story` and `evidenceLatest.story` (or `evidenceAtClose.story`):
  - `since open` with a worsening value: "246 s → 786 s".
  - `new` for a finding absent at open.
  - `resolved` for a finding absent now.

  Per item, the value shows as "then → now" in the expanded group. No second panel.
- **Entity references.** An item `ref` resolves through the existing `resourceResolverRegistry` (name + href) using a batched lookup. When the caller cannot read the resource, the link is hidden and the frozen label stays. Never show an empty state on a denial.

## 5. Display names: one contract for every plugin-defined id

### Inventory: plugin-defined ids that reach the UI raw today

| Id kind | Leak (file:line) |
|---|---|
| Collector id | `healthcheck-frontend/src/problems/HealthCheckProblemEvidence.tsx:72` (IdText); `auto-charts/AutoChartGrid.tsx:204` (`split(".").pop()`) and `:277` (hover title `collectorId · instanceKey`); `components/run-viewer.logic.ts:81` (falls back to split) |
| Health-check strategy id | `healthcheck-frontend/src/components/HealthCheckList.tsx:122` (`?? config.strategyId`); `pages/HealthCheckEditorPage.tsx:1015` |
| Assertion field key | `healthcheck-backend/src/problem-reporter.ts` (hand-built `field operator value` lines, stored in evidence) |
| Problem evidence keys / kind id | `problems-frontend/src/logic/problem-display.logic.ts:168` (`flattenEvidence` path labels) |
| Resource type (`catalog.system`) | `auth-frontend/src/components/TeamResourceGrantsEditor.tsx:30`, `ResourceField.logic.ts:45`, `lib/team-page.logic.ts:79` (all `split(".").at(-1)` turned into a noun) |
| Automation action id | `automation-frontend/src/pages/RunDetailPage.tsx:288,381`; `pages/use-run-names.ts:27` (`?? actionId`); `editor/action-leaf-cards.tsx:440` (label + qualified id inline) |
| Automation trigger id | `automation-frontend/src/components/EventCheckDialog.tsx:231` |
| Owner plugin id | `automation-frontend/src/pages/TemplatesPanel.tsx:154`, `editor/TriggersEditor.tsx:377`; `cache-frontend/src/components/CacheRuntimePanel.tsx:84` |
| Notification strategy id | `notification-frontend/src/components/deliveryAttemptsFilter.logic.ts:105` (`?? qualifiedId`) |
| Auth provider id | `auth-frontend/src/components/LinkRequestsTab.tsx:145` |
| Access rule id | `auth-frontend/src/components/RoleEditorPage.tsx:500,535` |
| Dashboard data-source id | `dashboards-frontend/src/components/PanelEditor.tsx:247` (acceptable: the error names a missing plugin, but it should say "a data source from a plugin that is not installed" and keep the id in a tooltip) |
| Log pattern id | `logstream-frontend/src/components/LogEventRow.tsx:111` |
| Secrets backend id | `secrets-frontend/src/components/secretsDisplay.logic.ts:17`, `backendSetup.logic.ts:164` (`?? backendId`) |

Not leaks: genuine instance identifiers (job ids, trace ids, client ids, pod ids, advisory ids). These are data a power user copies. They stay in `IdText`.

### Contract

Every registry entry already declares `label: Text`: `RegistryDefinition` and `toRegistryMetaDto` in `core/common/src/registry-meta.ts`, collector `displayName`, the problem kind `label`, field `label` in result contracts. The leak is not missing data. Each surface resolves names in its own way, and falls back to the id when its lookup misses.

1. **Frontend: one resolver mechanism in `@checkstack/frontend-api` (platform).**
   - `createDisplayNameSource({ namespace, useLookup })`, where `namespace` is a typed constant, for example `healthcheck.collector`, `healthcheck.strategy`, `automation.action`, `automation.trigger`, `notification.strategy`, `auth.resourceType`, `problems.kind` or `platform.plugin`.
   - The OWNING plugin's frontend contributes the source through `createFrontendPlugin({ extensions })`, backed by the list endpoint it already has (`getCollectors`, `listCapabilities`, `getResourceKinds`, ...). Queries dedupe, so 50 rows cost one request.
   - Consumers use `useDisplayName({ namespace, id })` or `<DisplayName namespace id />`. The platform never imports a domain package.
   - Namespace constants live in each owner's `*-common`, so consumers import the constant from the owner, which follows the allowed direction.
2. **Fallback, never the raw id as a label.** When the lookup misses (the plugin is uninstalled, the data is loading, or the caller is denied), humanize the local part (`metric-window` → "Metric window"), render it in normal text with a muted "(unknown plugin)" hint, and put the qualified id in a tooltip and in Technical details. While the lookup is loading, show a skeleton, not the id.
3. **Backend freezing.** Stored artifacts (problem evidence, run explanations, notifications) store the resolved `StoredText` at write time through the same registries (`resolveText(definition.label)`). History stays named after a plugin is removed.
4. **i18n.** Labels are `Text`, so a plugin moves to `defineMessages` without changing any type. `useDisplayName` resolves through `useText`, so one translation provider later covers every name.
5. **`IdText` is demoted.** It gets `data-raw-id` and its docs say: an instance identifier or a Technical-details value, never a type label.

### Guard tests (repo-wide)

- **Static guard** `scripts/check-raw-id-labels.ts`, run in `bun run check`. It fails on these patterns in `*-frontend/src` (outside tests and stories):
  - `<IdText value={...(collectorId|strategyId|kindId|actionId|triggerId|resourceType|qualifiedId|ownerPluginId|providerId)...}`
  - `.split(".").pop()` or `.at(-1)` on a variable named like an id
  - `?? <x>Id` in a label position

  Exceptions go in an explicit allowlist that requires a reason.
- **Registry conformance test** (backend plugin-manager, next to `instance-access-contract-conformance.test.ts`): every registered collector, strategy, problem kind, automation trigger and action, notification strategy, widget type, resource kind and field in a result contract must have a `label` that is non-empty, differs from its id, and does not match `/^[a-z0-9-]+(\.[a-z0-9-]+)+$/`. The same test fails any `allowMultiple` collector without `describeInstance` (`scripts/run-explanation.test.ts` already enforces this for collectors; extend it to `instanceNoun`).
- **E2E DOM guard:** on the problem page, run detail, the automation run page and the team page, collect every registered qualified id from the list endpoints. Assert that none appears as a text node outside a `[data-raw-id]` element or the Technical-details disclosure.

## 6. Actions

- **Primary**, sticky bottom bar on phone, header on desktop:
  - **Take it**, which sets the responder to me (the most common 2am action, one tap).
  - **Assign...**
  - **Open incident**: the existing `ProblemActionsSlot` filler. Becomes "View incident" when the problem is linked.
- **Overflow menu**, made of slot fillers each gated on its own contract:
  - Mute notifications for this problem
  - Follow / Unfollow
  - Run check now (`healthcheck_testNow`)
  - Copy link
  - Ask AI about this problem
- **Contextual links** in section 4, from story `ref`s and a new optional `ProblemLinksSlot`:
  - Open the check
  - Open the failing run
  - Open the stream or metric explorer pre-filtered on the item
  - Open the pattern

  Each is hidden when it can't be read. A finding item's own `ref` link sits inline on the item.

## 7. Layout

Phone (375 px):

```
┌──────────────────────────────────┐
│ ● Failing  · Warning · 13 min    │
│ 4 of 5 Centrifugo metrics        │
│ stopped reporting                │  <- story.headline
│ [Schwifty] [prod] [Centrifugo &  │  <- subject chips (links)
│  scrape targets]                 │
│ Nobody is on it                  │
├──────────────────────────────────┤
│ FINDINGS                         │
│ ✖ No new samples, last value 0   │
│   4 metrics · 246 s → 786 s  ▲   │  <- delta since open
│   ▸ up{job="centrifugo"}  786 s  │  (expanded on tap)
│   ▸ up{job="node"}        781 s  │
│   ...                            │
│ ✖ No samples in window · 1 metric│
│ ✓ 1 metric OK               ▸    │
├──────────────────────────────────┤
│ WHERE TO LOOK                    │
│ › Latest run of the check        │
│ › Metric stream "Schwifty Prom"  │
├──────────────────────────────────┤
│ Closes 2 min after it recovers ▸ │  <- lifecycle, one line
│ Timeline (6) ▸   Earlier (2) ▸   │
│ Technical details ▸              │
├──────────────────────────────────┤
│ [ Take it ] [ Incident ] [ ⋯ ]    │  <- sticky action bar
└──────────────────────────────────┘
```

Desktop: two columns. The left column (2/3) holds the headline, Findings and Where to look. The right rail (1/3) holds the responder and actions card, Lifecycle, Timeline and Earlier occurrences. Technical details is a full-width disclosure at the bottom. Every card keeps its own `bg-card` / `bg-surface`.

**Technical details contents:**
- kind label and kind id
- problem id
- dedupe key
- per-moment raw evidence JSON (copyable)
- each finding item's qualified collector id and entry id
- the kind's custom `ProblemEvidenceSlot` renderer, kept as the power-user view, so the 14 existing renderers keep working

## 8. Scope

**1.0 (one PR):**
- `ProblemStorySchema` plus `StoredText` in problems-common.
- The default story for kinds that send none.
- The health-check story built from `explainRun`, with grouping and merging.
- `instanceNoun` on collectors.
- The page restructure, with then/now as delta chips.
- `createDisplayNameSource` and `useDisplayName`, with sources for collector, strategy, problem kind, automation action and trigger, notification strategy, resource type and plugin.
- Fixes at every inventory site.
- The static guard and the registry conformance test.
- The story for the metricstream, logstream and anomaly kinds (the high-volume ones).
- Docs page update and a changeset (minor, BREAKING: evidence renderer moves under Technical details).

**Later:**
- Stories for the remaining kinds (they get the default meanwhile).
- The translation catalog and provider.
- The e2e DOM guard across all pages.
- Pre-filtered deep links into the metric explorer.

**Risks:**
- **Old stored evidence has no `story`.** On read, derive a fallback story from the legacy `collectors[]`: group by identical failed-assertion text, and label with the collector's resolved display name plus a "#n" number. Never show the raw id.
- **The grouping heuristic can over-merge.** Merge only on an exact rule key and an identical item set, and keep the expanded items list as ground truth.
- **Evidence size.** Story caps: 20 findings × 50 items, 300 characters per text field. Today's limit is 50 collectors × 20 lines, so the stored size stays in the same range.
- **Display-name lookups on large lists.** One deduped query per namespace, memoized. Respect the per-row hook rule (`performance.md`): resolve names in a list-level hook, never inside per-row slot fillers.
