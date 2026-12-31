---
title: Problems platform
description: How a plugin defines a kind of problem, reports it, notifies about it, renders its evidence and links other objects to it.
---

The problems platform turns a stream of "this is bad" / "this is fine again" signals into problems with a lifecycle: open, recovering, closed and flapping. It owns the storage, the timing windows, the flap and mute rules and a transactional notification outbox. A domain plugin owns everything specific: the kind's key and evidence, who may read it and how its messages are worded. The platform imports no domain plugin; plugins contribute kinds, link types and mute sources through `problemsExtensionPoint`.

## Packages

| Package | Contents |
| --- | --- |
| `@checkstack/problems-common` | `defineProblemKind`, `defineProblemLinkType`, `defineProblemEvidenceRenderer`, `defineStoryLinkResolver`, `ProblemStorySchema`, `diffStories`, the slots, the window math, routes, the RPC contract and the schemas. |
| `@checkstack/problems-backend-api` | The contract a contributing plugin imports: the three extension points `problemKindExtensionPoint`, `problemLinkTypeExtensionPoint` and `problemMuteSourceExtensionPoint` (each with the one verb `register`), the handles, `deferProblemKind` and the notify types. |
| `@checkstack/problems-backend` | The implementation: the lifecycle engine, storage, queue jobs, the outbox dispatcher and the read API. Contributors never import it, except its `/testing` harness in tests. |
| `@checkstack/problems-frontend` | The problems list page (`/problems`), the permalink page (`/problems/:problemId`), Settings > Platform > Problem settings and the reusable `ProblemsList` component. |

`problems` is a platform plugin (see [dependency direction](/checkstack/developer-guide/architecture/dependency-direction/)): a domain plugin depends on `problems-common` and `problems-backend-api`, never the other way round. A plugin author never needs the implementation package, so its default-export plugin and Drizzle schema stay out of your dependency tree.

## The lifecycle

Every kind uses the same three rules, driven by one knob, the recovery time R:

1. **Start.** The first `bad` report opens the problem and sends `opened`.
2. **Recovery time R.** After a `clear` report (or, for `clear: "quiet"` kinds, after no `bad` report for R) the problem is `recovering`. It closes after it stayed healthy for R and sends `recovered`. Failing again inside R continues the same problem and sends nothing.
3. **Flapping.** A `bad` report within W = max(1 h, 4 R) after it closed reopens the SAME problem as `flapping` and sends one `flapping` message. Nothing more is sent until it stayed healthy for S = max(30 min, 3 R); then it closes and sends one `recovered`.

A source that flaps for hours therefore sends four messages in all, on one problem row: `opened`, `recovered` (the first close, before anyone knew it would flap), `flapping`, and one final `recovered` with the flap summary after S. A source that fails again before R ends never closes, so it sends only `opened` and `recovered`.

A problem that its source closes with [`closeActive`](#register-and-report) did not recover, so the third rule does not apply to it: the next `bad` report opens a new problem and sends `opened`, also inside W. A `bad` report observed before that close is ignored.

| Window | Default | Meaning |
| --- | --- | --- |
| R | the kind's `recovery.defaultMs`, or the source's `recoveryMs` | Healthy time before it closes. Clamped to 0 .. 24 h. |
| W | max(1 h, 4 R) | Lookback in which a new failure counts as a flap. A kind or source may fix it with `flap.lookbackMs` / `flapLookbackMs`. |
| S | max(30 min, 3 R) | Healthy time before a flapping problem closes. |

A severity change sends `escalated` (and `deescalated` when the kind sets `notifyOnDeescalate`). Muting follows "you hear the end of what you heard the start of": a problem that opens while a mute source covers it is silent for its whole life, `recovered` is sent only when `opened` was, and a mute that ends while the problem is still open sends one `still-open`.

All state is in Postgres. Reports for one key are serialized with a transaction-scoped advisory lock; timers are queue jobs with deterministic ids plus a sweep every 60 s, so a lost job only delays a close. A report with a `sourceEventId` already applied for the key is ignored, so a redelivered job never applies twice.

## Define a kind

Define the kind once in your plugin's `*-common`. The key, the evidence, `gateId`, the `notify` callback and the evidence renderer are all typed from this one definition.

```ts
// plugins/queue-watch-common/src/problems.ts
import { z } from "zod";
import { Versioned } from "@checkstack/common";
import { defineProblemKind } from "@checkstack/problems-common";
import { catalogAccess, catalogResourceTypes } from "@checkstack/catalog-common";
import { pluginMetadata } from "./plugin-metadata";

export const queueStuckProblem = defineProblemKind({
  plugin: pluginMetadata,
  id: "queue-stuck",
  label: "Queue stuck",
  description: "A queue has not drained for longer than its limit.",
  icon: "Hourglass",
  // Every dimension of one problem thread: two keys that differ are two problems.
  // Versioned: stored with every problem, so a later shape change migrates it.
  key: new Versioned({
    version: 1,
    schema: z.object({
      queueId: z.string(),
      systemId: z.string(),
      environmentId: z.string().nullable(),
    }),
  }),
  // What the source knew; frozen at open and at close, kept as latest.
  evidence: new Versioned({
    version: 1,
    schema: z.object({
      systemName: z.string(),
      depth: z.number(),
      oldestJobAgeSec: z.number(),
    }),
  }),
  // Who may read it: anyone who can read the system.
  gate: {
    by: "resource",
    resourceType: catalogResourceTypes.system,
    rule: catalogAccess.system.read,
  },
  gateId: (key) => key.systemId,
  systemId: (key) => key.systemId,
  // environmentId defaults to key.environmentId when the key has that field.
  recovery: { defaultMs: 5 * 60_000 },
});
```

| Field | Notes |
| --- | --- |
| `label`, `description` | `Text`: a plain string or a message reference, so the kind can be translated. |
| `key`, `evidence` | `Versioned`. The version is stored on every problem; a stored key or evidence of an older version is migrated when it is read (`notify`, the problem page, the automation trigger payload) and stored evidence is migrated forward when a report at a newer version arrives. See [Evolving a key or evidence](#evolving-a-key-or-evidence). |
| `dedupeKey` | Optional `(key) => string`: the string that makes two keys the same problem thread. Default: the canonical JSON of the key. |
| `gate` | `{ by: "resource", resourceType, rule }` (read on the object `gateId(key)` names), `{ by: "rule", rule }` (a global rule; admin-only kinds) or `{ all: [...] }`. The backend applies it in SQL before limit and offset, so `total` counts only readable rows. |
| `systemId` | Shows the problem on the system and deletes it with the system. Omit for kinds without a system. |
| `recovery.clear` | `"edge"` (default) when the source reports `clear`; `"quiet"` when it only ever reports `bad` (spikes). |
| `defaultFollowers` | `"gate-rule-holders"`: holders of the gate's rules get the notifications without a follow (a mute still wins). Use it for admin-only platform problems. |
| `notifyOnDeescalate` | Send a message when the severity goes down. Default `false`. |

> [!TIP]
> The health check kind is the reference implementation: `healthCheckProblem` in `core/healthcheck-common/src/problems.ts` (key per check x system x environment, a per-assignment recovery time), the reporter in `core/healthcheck-backend/src/problem-reporter.ts` and the evidence renderer in `core/healthcheck-frontend/src/problems/`.

### Evolving a key or evidence

The dedupe key of a problem is stored with it (unique per kind while the problem is open). By default it is the canonical JSON of the key, so ADDING a field to the key changes the dedupe key of every new report and orphans the problems that are open now: the next report opens a duplicate. When you bump the key `version`, supply `dedupeKey` and keep returning the string the old shape produced for the same thread:

```ts
key: new Versioned({
  version: 2,
  schema: z.object({ queueId: z.string(), region: z.string() }),
  migrations: migrationChain<{ queueId: string }>().step({
    fromVersion: 1,
    toVersion: 2,
    description: "add region",
    migrate: ({ queueId }) => ({ queueId, region: "eu" }),
  }),
}),
// The v1 dedupe key was canonicalJson({ queueId }); region is not part of the thread.
dedupeKey: (key) => canonicalJson({ queueId: key.queueId }),
```

The dedupe key of a kind MUST stay stable for the life of the kind. Evidence has no such constraint: bump its version with a migration and old problems read back at the new shape.

## Register and report

Register the kind in your backend's `init()` through `problemKindExtensionPoint` and keep the handle. `register({ kind, notify })` checks that the kind belongs to the registering plugin. Calling `env.getExtensionPoint` from `register()` fails at boot; contributions made in `init()` are buffered until the problems platform is up, and its gate check runs after every plugin is ready.

```ts
// plugins/queue-watch-backend/src/index.ts
import { createBackendPlugin } from "@checkstack/backend-api";
import { problemKindExtensionPoint } from "@checkstack/problems-backend-api";
import { NotificationApi } from "@checkstack/notification-common";
import { queueStuckProblem } from "@acme/queue-watch-common";
import { pluginMetadata } from "./plugin-metadata";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      clients: { notification: NotificationApi },
      deps: {},
      init: async ({ clients }) => {
        const queueStuck = env.getExtensionPoint(problemKindExtensionPoint).register({
          kind: queueStuckProblem,
          // Called by the outbox dispatcher, at least once, only for messages
          // that are due under the flap and mute rules.
          notify: async ({ message, problem, idempotencyKey, flapSummary, defaultFollowerUserIds }) => {
            await clients.notification.notifyFollowers({
              alertTypeId: "queue-watch.queue",
              about: [{ targetTypeId: "catalog.system", resourceKey: problem.key.systemId }],
              ...(problem.environmentId ? { originEnvironmentId: problem.environmentId } : {}),
              subjects: [
                createSystemSubject({
                  id: problem.key.systemId,
                  name: problem.evidenceLatest.systemName,
                }),
              ],
              title: message === "recovered" ? `Recovered: ${problem.title}` : problem.title,
              body: [problem.summary, flapSummary].filter(Boolean).join("\n\n"),
              importance: problem.severity === "critical" ? "critical" : "warning",
              action: { label: "Open problem", url: problem.href },
              idempotencyKey,
              defaultFollowerUserIds,
            });
          },
        });
        // Wherever your source observes the condition (a queue job, a hook):
        startQueueChecks({
          check: async (queue) => {
            const result = await queueStuck.report({
              key: { queueId: queue.id, systemId: queue.systemId, environmentId: queue.environmentId },
              condition: queue.oldestJobAgeSec > queue.limitSec ? "bad" : "clear",
              severity: queue.oldestJobAgeSec > 4 * queue.limitSec ? "critical" : "warning",
              title: `Queue ${queue.name} is stuck`,
              evidence: {
                systemName: queue.systemName,
                depth: queue.depth,
                oldestJobAgeSec: queue.oldestJobAgeSec,
              },
              // What people read on the problem page, see "Tell the story" below.
              story: buildQueueStory({ queue }),
              observedAt: new Date(),
              sourceEventId: `${queue.id}:${queue.sampledAt.toISOString()}`,
            });
            // result: { problemId, href, state } (all null for a clear with nothing open)
          },
        });
        // Return the handle when afterPluginsReady needs it (`initResult`).
        return { queueStuck };
      },
    });
  },
});
```

When code set up in `register()` (a router, a hook subscriber) needs the handle before `init` has run, use `deferProblemKind` from `@checkstack/problems-backend-api`: it returns a handle at once whose calls wait until `registerOn` attaches the real one at the start of `init`.

```ts
import { deferProblemKind, problemKindExtensionPoint } from "@checkstack/problems-backend-api";

register(env) {
  const queueStuck = deferProblemKind({ kind: queueStuckProblem, notify });
  createRouter({ onQueueDeleted: (queueId) => queueStuck.deleteForSubject({ queueId }) });
  env.registerInit({
    deps: { logger: coreServices.logger },
    init: async ({ logger }) => {
      queueStuck.registerOn({
        extensionPoint: env.getExtensionPoint(problemKindExtensionPoint),
        logger,
      });
    },
  });
}
```

A call before `init` is a wiring smell, so waiting is bounded. At most 100 calls wait at once and each waits at most 5 minutes; a call past either bound is rejected with an error naming the kind (for example when `registerOn` is never called). `registerOn` logs a warning with the number of calls that waited and an error with the number that were rejected. Pass `limits: { maxPending, waitMs }` to `deferProblemKind` to change the bounds.

`report` validates the key and evidence against the kind's schemas and throws on a wrong shape. A report older than the last applied one for the key (`observedAt`) is ignored. An `observedAt` in the future (a source whose clock runs ahead) counts as now, so it cannot hide the reports that follow.

### Conditions that were already going on

A problem's `openedAt` is the `observedAt` of the report that opened it. When your source knows the condition was already present before that observation, for example a check that was already failing before problems were tracked (the first run after an upgrade), pass `alreadyOngoing: true`. A problem that report opens is stored with `backfilled: true`, and every surface calls its open time "First seen" instead of "Opened", because the real start is earlier and unknown. The flag is ignored when the report continues or reopens an existing problem, so it is safe to pass on every bad report whose previous state was already bad:

```ts
await checks.report({
  key,
  condition: "bad",
  severity: "error",
  title,
  evidence,
  observedAt: run.at,
  // The check was failing before this run: a problem opened now only marks when it was first seen.
  alreadyOngoing: previousStatus === "unhealthy" || previousStatus === "degraded",
});
```

The health-check source does exactly this. The rest of the handle:

```ts
interface ProblemKindHandle<TKey extends ProblemKey, TEvidence extends ProblemEvidence> {
  report(input: ProblemReportInput<TKey, TEvidence>): Promise<ProblemReportResult>;
  /** Delete every problem of this kind whose key contains `match`; returns the count. */
  deleteForSubject(match: Partial<TKey>): Promise<number>;
  /** Close the open problem of `key` at once, without a recovery time; false when there is none. */
  closeActive(args: { key: TKey; reason: string; story?: ProblemStoryInput }): Promise<boolean>;
  /** The keys of every problem of this kind that is not closed. */
  listActiveKeys(): Promise<TKey[]>;
  /** The problem of `key` that is not closed, if any. */
  findActive(key: TKey): Promise<ProblemSummary | null>;
  /** The latest evidence of that problem, e.g. for the names it was last reported with. */
  findActiveEvidence(key: TKey): Promise<TEvidence | null>;
  /** Correct stored wording (title, evidence, story). Sends nothing. Returns the number changed. */
  correctWording(args: {
    key?: TKey;
    correct: (stored: ProblemStoredWording<TKey, TEvidence>) => ProblemCorrectedWording<TEvidence> | null;
  }): Promise<number>;
  /** `findActive` for many keys in ONE query: a Map of dedupe key to the open problem. */
  findActiveMany(keys: readonly TKey[]): Promise<Map<string, ProblemSummary>>;
  /** The dedupe key of `key`, the lookup key of `findActiveMany`'s result. */
  dedupeKeyOf(args: { key: TKey }): string;
}
```

Call `closeActive({ key, reason })` when you stop watching something that still exists (it was paused or turned off): no later report would close its problem. People who got the "opened" message get the closing one, and `reason` is kept as the problem's note. Pass a `story` when the closing state reads differently from the last bad report. Nobody saw a recovery, so do not send a `clear` report for this: after `closeActive` the next `bad` report opens a new problem instead of a flapping one. Use `listActiveKeys()` to find the problems nothing watches anymore.

A title or evidence should name records, never carry their ids. If you could not read a name when you reported, write neutral words (`unknownName` from `@checkstack/common`), or the last name from `findActiveEvidence(key)`. A later report replaces the title only when it is a `bad` one, and never the evidence of the opening moment. Use `correctWording` for that: with a `key` it corrects the problem that is not closed, without one every stored problem of the kind, closed ones included. Return `null` from `correct` to leave a problem as it is.

Call `deleteForSubject({ queueId })` when the subject is deleted. A deleted problem that was still open is announced once through `problems.problem.resolved`, so its followers, such as an on-call page, end too. Problems of a deleted system are deleted for you: problems subscribes to the generic durable `coreHooks.resourceDeleted` hook (`core.resource.deleted`, from `@checkstack/backend-api`) and removes the problems of every deleted id. A plugin that stores a bare system id does the same, in `work-queue` mode so the cleanup runs once per cluster:

```ts
onHook({
  hook: coreHooks.resourceDeleted,
  listener: async ({ resourceType, ids }) => {
    if (resourceType !== catalogResourceTypes.system) return;
    for (const systemId of ids) await removeRowsOf({ systemId });
  },
  options: { mode: "work-queue", workerGroup: "my-plugin-system-deleted", staleAfterSeconds: "never" },
});
```

The subscription is removed automatically when your plugin is uninstalled.

> [!IMPORTANT]
> Pass `idempotencyKey` to `notifyFollowers`. The dispatcher marks a message sent only after `notify` returns; if the process dies in between, the retry carries the same key and the notification backend sends nothing twice. The key also dedupes the external status-page sinks and, when one of them fails, `notifyFollowers` throws after the in-app deliveries so the outbox retry reaches only the sinks that did not deliver.

## Tell the story

A problem page leads with a **story**, not with evidence: one plain-language headline, the symptoms grouped, and where to look next. Your kind writes the story; the platform stores it, compares it with the story at open and renders it. The page never shows a raw id, so every name in a story is text (`StoredText`) or a resolved link.

Pass `story` as a top-level field of `report()`. It is **required** on a `condition: "bad"` report, at the type level (`ProblemBadReportInput`), so a kind that forgets it does not compile. It is recomputed on every bad report. A `condition: "clear"` report may omit it: the platform keeps the latest story and freezes it at close, so a recovered problem still reads "what broke" (do not build a "recovered" story just to have one). A problem stored before stories existed has no story and keeps the renderer fallback described below.

```ts
import { defineMessages, toStoredText } from "@checkstack/common";

const messages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    headline: "{stalled} of {total} metrics stopped reporting",
    stalled: "Stopped receiving samples",
    age: "Last sample age",
    metricLabel: "{name}",
    openStream: "Open stream",
  },
});

await metricWindowKind.report({
  key: { streamId },
  evidence,
  story: {
    headline: toStoredText({ ref: messages.headline, params: { stalled: 4, total: 5 } }),
    findings: [
      {
        id: "stalled",
        symptom: toStoredText({ ref: messages.stalled }),
        items: [
          {
            id: metric.name,
            label: toStoredText({ ref: messages.metricLabel, params: { name: metric.displayName } }),
            state: "failing",
            facts: [{ field: toStoredText({ ref: messages.age }), value: { type: "duration", ms: 786_000 }, worseWhen: "higher", expected: "under 60 s" }],
          },
        ],
      },
    ],
    links: [
      { namespace: "metricstream", kindId: "stream", label: toStoredText({ ref: messages.openStream }),
        resourceType: "metricstream.stream", resourceId: streamId, role: "primary" },
    ],
  },
});
```

| Field | Meaning |
| --- | --- |
| `headline` | One sentence: what is wrong. Required. |
| `findings[]` | Groups of one symptom each, with `items[]`. An item has a stable `id` (unique inside the story, the key the comparison uses), a `label`, a `state` of `failing` or `ok`, and `facts[]`. |
| `facts[]` | `{ field, value, expected?, worseWhen? }`. `field` is `StoredText`. `value` is a `MeasuredValue` (a time, a duration, a number with its unit, or text), so the page formats it for the reader; plain text is only for a value without a measure, such as an error code. The API returns the text in `value` and the typed value in `measured`; read it with `storyFactValue`. `worseWhen` is `"higher"` or `"lower"`: the direction that is bad news. The "then" value comes from the story at open, matched by `field.key`. |
| `links[]` | Namespaced references, never URLs or names: `{ namespace, kindId, label, resourceType, resourceId, role }`. `role` is `subject` (a chip in the header), `primary` (the page's main button) or `related` (listed under "Where to look"). |

Stories are capped (`STORY_LIMITS`): extra groups, items, facts and links are cut, and long texts are shortened, so you can pass an error message as it is. Group ids must be unique in the story and item ids in their group. A malformed story is left out with a warning in the log; the problem is still opened and shows its summary.

### StoredText

Persisted text cannot hold a function or a `MessageRef`, so a story stores `StoredText` (`{ key, default, params? }`). `toStoredText({ ref, params })` builds it from a `defineMessages` entry; `useText()` in the frontend resolves it through the active locale and falls back to `default` with the params filled in. `resolveStoredText()` does the same on the backend.

### Trend and the comparison with the start

The platform stores the story at open, the latest story and the story at close, and computes `trend` (`worse`, `same`, `better`) with the pure `diffStories({ atOpen, later })` from `@checkstack/problems-common`. More failing items than at open is worse, fewer is better. When the same items still fail, the facts that carry `worseWhen` decide: all that moved must agree. When nothing measured can tell, there is **no trend**, and the page says nothing instead of "unchanged". The diff marks each item `new`, `failing`, `recovered` or `ok` and carries `before -> now` per fact. A problem opened before stories existed has no story at open: the first story it receives becomes its baseline. Problems with no story at all read back a default story (the summary or title as headline) and the page falls back to the kind's evidence renderer.

### Links resolve through their owner

A stored link keeps only identity. At page load the platform resolves all links in one batched call per namespace through a resolver the **owning** plugin contributes, so `problems` never imports a domain package. The resolver returns the current name and href, or `null` when the viewer cannot read the target (the link is then hidden).

```tsx
import { defineStoryLinkResolver } from "@checkstack/problems-common";

export const metricstreamStoryLinks = defineStoryLinkResolver({
  scope,
  namespace: "metricstream",
  resolve: async ({ links, client }) => {
    const streams = await client(MetricstreamApi).listStreamsForPicker.call({});
    return Object.fromEntries(
      links.map((link) => {
        const stream = streams.find((candidate) => candidate.id === link.resourceId);
        return [storyLinkKey(link), stream ? { name: stream.name, href: `/metrics/${stream.id}` } : null];
      }),
    );
  },
});
```

A resolver hides a link only when the target is not available to the viewer: the server refused them (`FORBIDDEN`) or the target is gone (`NOT_FOUND`). Use `hideUnavailableTarget` (`.catch(hideUnavailableTarget)` on a target read) or `isAccessDeniedError`, both from `@checkstack/problems-common`, and let every other failure propagate: the page then says it could not resolve links instead of showing none. A link that opens an editor must resolve to `null` for a viewer who can only read (the telemetry source link checks the update permission).

### Story links from health-check strategies and collectors

A health-check story is built by the platform from the stored run. A strategy or collector adds "where to look next" through the optional `storyLinks` hook (`HealthStoryLink` in `@checkstack/healthcheck-backend-api`). A stream strategy leads with "Open stream":

```ts
storyLinks({ config }: { config: Record<string, unknown> }) {
  return typeof config.streamId === "string"
    ? [metricstreamStreamStoryLink({ streamId: config.streamId, role: "primary" })]
    : [];
}
```

The first `primary` contribution becomes the story's primary link and "Open check" is demoted to related; the catalog system is always linked as related. Collectors count their failing instances in their own noun ("4 of 5 requests"): `instanceNoun: { singular, plural }` is required on every `CollectorStrategy`.

### Stories of the platform kinds

The kinds the platform ships write their stories the same way. Use them as examples; each builder is a pure function with unit tests next to it.

| Kind | Headline | Finding item | Link namespace |
| --- | --- | --- | --- |
| Too many waiting jobs | "{n} jobs are waiting in the job queue, so background work runs late" | The job queue, with jobs waiting against the warning level | `queue` (queue settings) |
| Satellite offline | "Satellite 'office-berlin' has not reported for 9 minutes" | The satellite, with last heartbeat and region | `satellite` |
| Script package vulnerability | "Script package 'axios' has a critical security advisory: ..." | The advisory (its id is the item id), with severity and affected versions | `script-packages` |
| GitOps sync failing | "GitOps sync from 'acme/infra' on GitHub failed" | The repository, with the error and the sync interval | `gitops` |
| Automation failing | "Automation 'Page on-call' failed 3 times in a row at step 'Send Slack message'" | The failed step (its path is the item id), named by the action's display name | `automation` (automation and run) |
| Automation problem | The title the automation set | The facts the step attached, one finding | `automation` |
| Webhook deliveries failing | "Webhook deliveries to 'https://hooks.example.com' failed 3 times in a row" | The endpoint, with the last response and error | `automation` (last failed run) |

```ts
import { automationRunStoryLink } from "@checkstack/automation-common";

// A plugin that links into another plugin's namespace builds the link with the owner's helper.
links: [automationRunStoryLink({ automationId, runId, role: "primary" })];
```

### Display names for ids

See [Display names for ids](/checkstack/developer-guide/frontend/display-names/) for the full rule and every namespace.

Anywhere a page would show a plugin-defined id (a collector, a strategy, a problem kind), show `<DefinitionName namespace id />` from `@checkstack/ui` instead. The owning plugin registers a namespace once; lookups are batched per namespace and deduplicated by react-query.

```ts
export default createFrontendPlugin({
  metadata: pluginMetadata,
  displayNames: [
    {
      namespace: "collector",
      noun: "collector", // required: used for "Unknown collector #2"
      resolve: async ({ ids, client }) => {
        const names = await client(HealthCheckApi).getDefinitionNames.call({ collectorIds: ids });
        return Object.fromEntries(
          Object.entries(names.collectors).map(([id, { displayName }]) => [id, displayName]),
        );
      },
    },
  ],
});
```

The resolution order is the stored label, then the registry, then "Unknown {noun}" (numbered when several distinct ids are unknown in one list). A skeleton shows while the batch loads, and the raw id is only ever a hover tooltip.

## Render the evidence

The permalink page shows the evidence at open next to the latest (or the close). When the problem has no story with findings, this fills the Findings position; otherwise it sits under "Technical details". Without a renderer it shows a labeled table. Contribute a renderer typed from the kind:

```tsx
// plugins/queue-watch-frontend/src/index.tsx
import { createFrontendPlugin, extensionScope } from "@checkstack/frontend-api";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { pluginMetadata, queueStuckProblem } from "@acme/queue-watch-common";

// The extension id is minted by the scope: "queue-watch.problem-evidence.<kind id>".
const queueStuckEvidence = defineProblemEvidenceRenderer({
  scope: extensionScope({ plugin: pluginMetadata }),
  kind: queueStuckProblem,
  component: ({ evidence, moment }) => (
    <p className="text-sm">
      {moment === "open" ? "Was" : "Is"} {evidence.depth} jobs deep, oldest {evidence.oldestJobAgeSec}s.
    </p>
  ),
});

export default createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [queueStuckEvidence],
});
```

For a list of facts, render `FactList` from `@checkstack/ui`; it skips `undefined` entries, so optional facts need no extra branching:

```tsx
import { FactList } from "@checkstack/ui";

defineProblemEvidenceRenderer({
  scope,
  kind: queueStuckProblem,
  component: ({ evidence }) => (
    <FactList
      facts={[
        { label: "Depth", value: evidence.depth },
        evidence.oldestJobAgeSec > 0 ? { label: "Oldest job", value: `${evidence.oldestJobAgeSec}s` } : undefined,
      ]}
    />
  ),
});
```

Stored evidence that no longer matches the schema (written by an older release) renders nothing and the page falls back to the table. Evidence is stored JSON, so add a new evidence field as `.optional()` and render it only when present; problems opened before the release keep their old evidence.

Every kind needs a renderer, registered in the frontend plugin, and a test next to it (`problem-evidence.test.tsx` beside `problem-evidence.tsx`). In this repository, `scripts/problem-evidence-renderers.test.ts` fails when a kind has no renderer, a renderer is not registered, or a renderer has no test that renders it. `renderProblemEvidence` from `@checkstack/test-utils-frontend` renders a renderer the way the problem page does (stored evidence parsed first, inside a router):

```tsx
import "@checkstack/test-utils-frontend/setup";
import { expect, it } from "bun:test";
import { renderProblemEvidence } from "@checkstack/test-utils-frontend";
import { queueStuckEvidence } from "./problem-evidence";

it("renders the stored evidence", () => {
  const { text, empty } = renderProblemEvidence({
    renderer: queueStuckEvidence,
    evidence: { depth: 1200, oldestJobAgeSec: 340 },
  });
  expect(empty).toBe(false);
  expect(text).toContain("1200");
});

it("renders nothing for evidence that no longer matches the kind", () => {
  expect(renderProblemEvidence({ renderer: queueStuckEvidence, evidence: {} }).empty).toBe(true);
});
```

Header actions (for example "Open incident") go into `ProblemActionsSlot`, whose context is `{ problem: ProblemDetail }`; a filler gates itself on its own contract.

## Show problems in your pages

`ProblemsList` from `@checkstack/problems-frontend` lists the problems the caller can read, each linking to its permalink:

```tsx
import { ProblemsList } from "@checkstack/problems-frontend";

<ProblemsList systemIds={[system.id]} environmentId={environmentId} />;
```

| Prop | Default | Meaning |
| --- | --- | --- |
| `systemIds` | all | Only these systems. |
| `environmentId` | all | An id shows that environment plus problems not tied to one (marked "All environments"); `null` shows only those not tied to one. |
| `states` | open, recovering, flapping | Which states. |
| `kindIds` | all | Only these kinds. |
| `limit` | 50 | Rows (max 200). |
| `emptyTitle` / `emptyDescription` | "No problems" | The empty-state text. |
| `emptyVariant` | `"state"` | `"state"` renders the full empty state; `"line"` renders one muted line, for a page that already says all is well around it (Home). |

## Link objects to problems

A plugin whose objects relate to problems (an incident, a deploy) defines a link type with its own read gate. A link shows on a problem only to callers who can read the linked object, and problems linked to an object are listed only to callers who can read both sides.

```ts
// core/incident-common/src/problem-links.ts
import { defineProblemLinkType } from "@checkstack/problems-common";
import { resolveRoute } from "@checkstack/common";

export const incidentProblemLink = defineProblemLinkType({
  plugin: pluginMetadata,
  id: "incident",
  label: "Incident",
  gate: { by: "resource", resourceType: incidentResource.type, rule: incidentAccess.incident.read },
  href: (incidentId) => resolveRoute(incidentRoutes.routes.detail, { incidentId }),
});
```

```ts
// core/incident-backend/src/problems.ts (called from init)
// linkTypes = env.getExtensionPoint(problemLinkTypeExtensionPoint)
const links = linkTypes.register({
  linkType: incidentProblemLink,
  // Called at least once per significant lifecycle event of a linked problem
  // (opened, reopened, escalated, deescalated, closed, unmuted), even while
  // notifications are muted. Key your write on idempotencyKey.
  onProblemEvent: async ({ objectId, eventType, note, title, href, idempotencyKey }) => {
    await service.addProblemEventUpdate({
      incidentId: objectId,
      message: problemEventUpdateText({ eventType, title, href, note }),
      sourceKey: idempotencyKey,
    });
  },
});

// In a handler, with the ACTING principal, BEFORE writing anything:
await links.assertReadable({ problemIds, actor: context.user });
for (const problemId of problemIds) {
  await links.link({ problemId, objectId: incident.id, label: "INC-12 Payments degraded" });
}
```

`ProblemLinkHandle` also has `unlink`, `listLinked({ objectId, actor })` and `deleteForObject({ objectId })` for when the object is deleted.

## Mute sources

Maintenance windows and incident suppression silence problems without the platform importing them. The owner contributes a mute source, which answers "does a mute cover this problem right now?" from shared tables, and tells the platform when a mute may have ended:

```ts
// core/maintenance-backend/src/problems.ts
const mute = env.getExtensionPoint(problemMuteSourceExtensionPoint).register({
    id: "window", // the mute kind is maintenance.window
    noun: "maintenance window", // how the timeline names one mute (a `Text`)
    // Who may read the label below and the mute's id.
    gate: { by: "resource", resourceType: maintenanceResource.type, rule: maintenanceResource.rules.read },
    mutedFor: async ({ systemId }) => {
      if (!systemId) return null;
      const maintenance = await service.findSuppressingMaintenance(systemId);
      return maintenance ? { id: maintenance.id, label: maintenance.title } : null;
    },
  });

// AFTER the write that may have ended the mute committed (completed, closed,
// suppression switched off, a system removed, deleted):
await mute.ended({ muteId: maintenanceId });
```

The timeline names the mute from `noun` and the `label` that `mutedFor` returns, for example `Opened while silenced by the maintenance window "DB upgrade"`. Without either it reads `Opened while silenced`; the internal mute kind is never shown. The label is the name of a record of yours, and not everybody who sees the problem may see that record: `gate` says who may. A source without a `gate` uses the gate of its `linkType`; a source with neither shows the label only to people who administer problems. The label of a linked object is shown under the gate of its link type.

The rules, "you hear the end of what you heard the start of":

| Situation | Messages |
| --- | --- |
| Opens while a mute covers it, closes during the mute | none, ever |
| Opens while muted, flaps during the mute, still open when it ends | one `still-open` |
| Announced before the mute, gets worse and recovers during it | `escalated` is silent, `recovered` is sent |
| Announced before the mute, gets worse during it and is still worse when it ends | one `escalated`, when the mute ends |
| Muted, and another mute still covers it when the first ends | none (silent under the other mute) |
| Muted, and the mute source fails when asked again | none (stays silent, logged) |

`ended` asks the sources again about every open problem the mute silenced. A problem the same mute still covers is untouched (so a call for an unrelated change is harmless and repeated calls send nothing more). A minutely sweep asks again about every muted open problem as well, so a missed `ended` (a crash, a deleted record) still ends in one `still-open`.

Set `linkType` on the source to link every problem it silences to the mute's object in the same transaction. Incident suppression does this, so a silenced problem shows on the incident it was silenced by and its lifecycle lands on the incident timeline as internal updates:

```ts
muteSources.register({
    id: "suppression",
    noun: "incident",
    linkType: incidentProblemLink, // must be a link type of the same plugin
    mutedFor: async ({ systemId }) => {
      const incident = systemId ? await service.findSuppressingIncident(systemId) : null;
      return incident ? { id: incident.id, label: `INC-${incident.number} ${incident.title}` } : null;
    },
  });
```

## Test a kind

Prove that your source opens and recovers its problems, words its messages and gates reads correctly, without a database:

```ts
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { canReadProblemOfKind, staticGateFacts } from "@checkstack/problems-common";

const problems = createInMemoryProblems({
  kind: queueStuckProblem,
  notify: async (context) => void sent.push(context),
});
await problems.handle.report({ ...input, condition: "bad" });
await problems.handle.report({ ...input, condition: "clear" });
await problems.advance(5 * 60_000); // fire the close timer
expect(problems.messages.map((m) => m.message)).toEqual(["opened", "recovered"]);

// Read leak: a team grant on another system does not reveal it.
const facts = staticGateFacts({
  scopes: [{ resourceType: catalogResourceTypes.system, scope: { kind: "ids", ids: ["other"] } }],
});
expect(canReadProblemOfKind({ kind: queueStuckProblem, key, facts })).toBe(false);
```

`createInMemoryProblems` runs the same pure lifecycle as the Postgres store, so flapping, quiet closes and relapses behave as in production. A `story` passed to `report` is normalized and stored the same way, and `problems()` and the notification `context.problem.story` expose it, so you can assert headlines, finding ids and links in a unit test.

## Test your contribution

`@checkstack/problems-backend/testing` runs the real lifecycle engine, store and outbox on a test database with a clock you control. Use it in an integration test to prove your kind, link type or mute source end to end:

```ts
import {
  createProblemsTestEnv,
  problemsMigrationsFolder,
  problemsSchema,
} from "@checkstack/problems-backend/testing";

const problemsDb = await withTestDb({ schema: problemsSchema, migrationsFolder: problemsMigrationsFolder });
const now = { value: new Date("2026-06-01T09:00:00Z") };
const env = createProblemsTestEnv({ db: problemsDb.db, now });

const mute = wireMyMuteSource({ muteSources: env.extensionPointsFor({ pluginId: "maintenance" }).muteSources });
const checks = env.extensionPointsFor({ pluginId: "fakehealth" }).kinds.register({
  kind,
  notify: async ({ message }) => sent.push(message),
});

await checks.report({ key, condition: "bad", severity: "error", title, evidence, story, observedAt: now.value });
await env.advance(3 * 60_000); // fires due close timers, then drains the outbox
await mute.ended({ muteId });
await env.drain();
await env.sweepMutes(); // the minutely mute pass
```

## Kinds that ship

Every kind, with its key, recovery time, gate and default followers, is listed in [Problem kinds](/checkstack/user-guide/reference/problem-kinds/). Each lives in its owning plugin's `*-common/src/problems.ts`, with the reporter and message wording in `*-backend/src/problems.ts`. Automations open their own problems with the `automation.open_problem` and `automation.close_problem` actions (see [Open problems from automations](/checkstack/user-guide/guides/open-problems-from-automations/)).

## Automation triggers

The outbox also emits one hook of `problemHooks` (`@checkstack/problems-common`) per lifecycle event, and automation-backend turns them into the triggers `automation.problem_opened`, `_escalated`, `_flapping`, `_recovered`, `_unmuted` and `_resolved` (`core/automation-backend/src/problem-triggers.ts`). The payload schema is `ProblemTriggerPayloadSchema`; automation marks its `systemId` as a catalog system so a run is about the problem's system. The kind's gate also decides which automations receive the event: the service account needs what `getProblem` asks for, read through `problemGateReaderRef` (`@checkstack/problems-backend-api`). An event whose kind is not registered, or whose key no longer parses, reaches only accounts that administer problems.

| Hook | Timeline event | Notes |
| --- | --- | --- |
| `problems.problem.opened` | `opened` | |
| `problems.problem.escalated` | `escalated` | `note` is `"From <old> to <new>"`. |
| `problems.problem.flapped` | `reopened` | The trigger is `automation.problem_flapping`. |
| `problems.problem.recovered` | `recovering` | Only when the problem is `recovering`; a pass while flapping writes no outbox row. |
| `problems.problem.unmuted` | `unmuted` | A mute ended and the problem is still open. |
| `problems.problem.resolved` | `closed` | Also sent for an open problem that is deleted with its subject. |

A subscriber ignores event values it does not know: a later release may add hooks and payload values.

The hook is emitted BEFORE the kind's `notify` and the link hooks, in its own transaction, so a slow or failing notification neither delays nor loses an automation or an on-call page. The emit and its stamp (`trigger_emitted_at`) commit together, so every row starts its automations exactly once in the event log; delivery to a subscriber is at least once. Mutes do not apply: a muted problem still fires its triggers. The outbox drains only once every plugin is up (hooks can be emitted from `afterPluginsReady` on); rows written earlier wait for the next dispatch job or the minutely sweep. `createProblemsTestEnv` records every emitted trigger in `env.triggers`.

The problems platform cannot import automation-backend (automation depends on problems for its own kinds), so the hooks and the payload schema live in `problems-common` and the trigger wiring lives in automation-backend.

## Read API and AI

The `problems` contract (`/api/problems/v1`) has `listProblems`, `listRecurringProblems`, `getProblemCounts`, `getProblem`, `listProblemKinds`, `listLinkedProblems` and the retention settings. Every read applies each kind's gate before pagination; a problem the caller cannot read is `NOT_FOUND`. The procedures are exposed as AI tools, and the `problems` guidance section explains when to use them. Every problem in a read carries `backfilled`: when it is `true`, `openedAt` is when the problem was first seen, and the guidance tells agents to say "first seen" rather than "opened".

### Filters for Home

`listProblems` takes two filters the Home page uses:

- `withoutSystem: true` lists only problems that are not tied to a system (a disconnected satellite, a platform problem).
- `changedSince` (RFC 3339) lists problems that changed at or after that time. A problem changed when it opened (`opened_at`), closed (`closed_at`, a recovery), escalated to a higher severity (an `escalated` timeline event) or started flapping again (a `reopened` or `failing` timeline event). Pair it with `states` to choose what is listed: the default open, recovering and flapping states leave out the problems that recovered, so ask for `closed` too to see recoveries. `problems_opened_at_idx` and `problem_events_at_idx` serve the predicate, and the per-kind read filter still runs in SQL before pagination.

`listRecurringProblems({ systemIds?, days, minOpens })` lists the problem keys (a failing check on a system and environment, an anomaly series, a satellite) that opened at least `minOpens` problems in the last `days` days (1 to 30), most opens first and the most recent first among equals, at most 10:

```ts
const { items } = await problemsClient.listRecurringProblems({ days: 7, minOpens: 3 });
// [{ key: "<kindId>:<dedupe key>", title, opens: 5, lastOpenedAt, href: "/problems/<latest id>" }]
```

An open counts once per problem row that opened in the window (a flapping problem that keeps coming back inside the flap window is one row; see "The lifecycle"). It is one grouped query over the caller's readable problems, so a problem the caller cannot read is never counted. `href` is the permalink of the most recent problem of the key.

## Responders

A problem has a nullable `responder_user_id` (the person handling it). Problems knows nothing about who sets it: a person, or a plugin such as on-call, calls `setProblemResponder`.

```ts
const result = await problemsClient.setProblemResponder({
  id: problemId,
  userId: "user-1", // null clears
  onlyIfUnset: true, // never overwrites a person's choice
});
// { status: "set" | "cleared" | "unchanged", responderUserId: "user-1" | null }
```

- Access: the `problems.responder.operate` rule (capability "Assign problem responders", level operate) is enforced by the procedure; the handler also applies the problem's kind read gate (`canAssignResponder`, the same decision as `getProblem`), so a caller who cannot read the problem gets `NOT_FOUND`. Trusted services pass the gate. The new responder must be an existing user, otherwise `BAD_REQUEST`.
- Every change adds a `responder` timeline event ("Ada is handling it", "Nobody is handling it"); a no-op writes nothing.
- Reads: `ProblemSummary` carries `responderUserId` and `responderName` (resolved from auth when read).
- A deleted user is cleared from every problem (through `env.onUserDeleted`).
- Home: problems contributes a `triageResponderExtensionPoint` provider that names the responder of each system's longest-open active problem, so Home shows "Responder: <name>" without triage knowing problems.

## Storage and retention

| Table | Contents |
| --- | --- |
| `problems` | One row per problem thread (current state, evidence, windows, flap count, `responder_user_id`, and `backfilled` for a problem whose condition predates tracking). A unique partial index allows one active problem per kind and key. |
| `problem_events` | The timeline. |
| `problem_outbox` | Messages waiting for the dispatcher, written in the same transaction as the state change. Its trigger is emitted first; then the message is claimed with `FOR UPDATE SKIP LOCKED`, one row at a time with a 5 minute lease, retried with backoff and given up after 10 attempts. |
| `problem_links` | Links to other objects. |
| `problem_source_events` | Applied `sourceEventId`s (dedupe), swept after 7 days. |

Closed problems, their timelines and links are deleted after the retention set in **Settings > Platform > Problem settings** (default 180 days). Open, recovering and flapping problems are never deleted by retention.

## Guards

- At boot, every registered kind's gate rules must be registered access rules and its resource types registered resource kinds; otherwise the plugin fails loudly.
- `mutes.it.test.ts` pins mute links in the same commit, `ended` while the mute still covers, a hand-over to another mute, the sweep, a failing source and that one drain sends every queued message of a problem in order.
- `problems.it.test.ts` pins the lifecycle, flapping (four messages, one row), `sourceEventId` dedupe, concurrent reports under the advisory lock, crash-safe dispatch with a stable idempotency key, `SKIP LOCKED` claims, the per-kind read leak matrix, deletes, retention, mutes and the index plans (`EXPLAIN`).
