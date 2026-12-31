---
title: Log streams
description: Ship high-volume application and infrastructure logs to Checkstack, group them into patterns, and assert on windowed log metrics as health checks.
---

A log stream is a push endpoint that accepts high-volume application or infrastructure logs, stores them cheaply, and turns them into something you can monitor. Checkstack aggregates every line into per-minute counters, groups similar lines into message patterns, keeps a capped sample of raw lines for investigation, and exposes the whole stream as a health-check type so you can alert on log-derived metrics with the same assertions, incidents, and status pages you already use.

Log streams are for volume that would overwhelm a per-line pipeline: hundreds to thousands of lines per second. Nothing is evaluated per line. Ingestion is cheap and batched, and health is a periodic read of pre-aggregated counters. See [Ship logs to a stream](/checkstack/user-guide/guides/ship-logs/) for the shipper setup, and [Health checks](/checkstack/user-guide/concepts/health-checks/) for the assertion and status model that log streams plug into.

To search lines across several streams at once, or to jump from a log line to its trace, use [Logs, metrics and traces](/checkstack/user-guide/concepts/signals-explorer/) under **Explore > Logs, metrics and traces**. Open a stream there to see its own page, and change it on that page's **Settings** tab.

## What a stream captures

Every line you send is normalized into a common shape regardless of the protocol it arrived on:

- A **timestamp** (the event time, defaulting to when Checkstack received the line).
- A **severity band**: one of `trace`, `debug`, `info`, `warn`, `error`, `fatal`. Sources speak different severity dialects (OpenTelemetry severity numbers, free-text level names like `ERROR` or `warning`, syslog priorities), and Checkstack folds all of them into those six ordered bands so every aggregate and assertion shares one vocabulary.
- The **message body**, truncated to the stream's max line size.
- **Attributes** (structured key/value fields) and **resource** attributes such as `service.name`, plus trace and span ids when present.

### Severity rules

Applications disagree about severity. One framework logs `WARNING` where another logs `warn`; a legacy service might emit its real errors at `INFO`. Each stream can therefore carry **severity rules**, edited in its settings, that adjust how lines are banded without touching the shipper:

- **Value mapping** rewrites a source severity value to a band of your choice. If a framework says `WARNING` and you want it treated as an error, map it. Matching is case-insensitive, and each protocol is keyed on its natural severity field (the level name for JSON logs, the severity text for OpenTelemetry, the standard severity keyword for syslog).
- **Pattern overrides** re-band every line that matches a chosen pattern. This is the tool for the service that logs genuine failures at `INFO`: pick the failure pattern and mark it `error`, and those lines count as errors everywhere - in charts, assertions, sampling, and spike detection.

Severity rules apply to lines as they arrive; they do not rewrite history.

## Environment

A stream can belong to one environment, chosen in the **Environment** field when you create it or later in its settings. Choose **All environments** (the default) for a stream that is not tied to one. When you select an environment in the top bar, [Logs, metrics and traces](/checkstack/user-guide/concepts/signals-explorer/) shows the streams of that environment plus the streams with no environment, and the stream counts on the Explore landing card follow the same rule. Metric and trace streams have the same field. The stream management lists under Settings always show every stream you can manage: each has an **Environment** column and an **Environment** filter that starts on all environments (it does not follow the top bar). Pick **No environment** in the filter to find streams that apply everywhere. You can only choose an environment that exists in the catalog; if an environment is deleted, the streams that used it are switched back to **All environments** automatically.

## Tiered storage

A stream keeps data at two fidelities so it can carry full volume without unbounded growth.

**Aggregates carry the full volume.** Every line increments per-minute severity counters (how many `error` lines this minute, how many `warn`, and so on) and per-minute pattern counters. These minute buckets are complete: no sampling, no loss. They are what health checks and charts read, so your metrics reflect every line even when raw storage is capped. Minute buckets are rolled up into hourly buckets as they age.

**Raw lines are a capped, investigable sample.** Storing every raw line at thousands per second is neither cheap nor useful, so Checkstack keeps a representative subset in the log explorer:

- Lines of a pattern you [stopped storing](#stop-storing-noisy-patterns) are never stored raw (their counts still land in every aggregate).
- `warn` and above are always kept. These are the lines you investigate.
- `info`, `debug`, and `trace` keep the first few lines per pattern each minute (for shape coverage) plus a small random sample of the rest, set by **Info and debug lines to keep** in the stream's settings. It is a percentage: 5 keeps 5% of them.
- A hard per-minute cap bounds raw rows per stream; sampled overflow is dropped and counted. `warn` and above is never dropped.

Because aggregates are complete and raw lines are sampled, a chart or assertion may show 5,000 `info` lines in a minute while the explorer holds only a fraction of them. That is by design: assert on the aggregates, use raw lines to investigate.

A search ends after 5 seconds with a message that asks for a shorter time range. This happens when a rare text has to be looked for in millions of stored lines. A filter by severity or pattern helps as well.

Health checks can look at a window that is longer than the minute buckets are kept. The older part is then read from the hourly buckets, starting at the full hour.

## Message patterns

Checkstack groups similar log lines into **patterns** using the Drain algorithm. Before a line is grouped, its variable parts (standalone numbers, hex ids, UUIDs, generated ids such as Prisma cuids, IP addresses, timestamps, quoted strings, emails, URLs) are masked to a single wildcard token `<*>`, and the remaining tokens form a template. A digit that is part of a name (`S3`, `utf8`, `sha256`) is kept as-is - only values behind a separator (`user 4821`, `db-9`, `code=500`) are treated as variables. Lines that differ only in those variable parts collapse to one pattern:

```text
User 4821 logged in from 10.0.0.4   ->  User <*> logged in from <*>
User 9330 logged in from 10.2.7.1   ->  User <*> logged in from <*>
```

Both lines belong to the pattern `User <*> logged in from <*>`. Patterns let you see the shape of your logs (a handful of patterns instead of millions of lines), count occurrences of a specific message, and notice when a brand-new kind of line appears. Each pattern records its text, a sample line, first and last seen times, an approximate total count, and the worst severity seen for it.

### How lines are grouped

Patterns are mined with a fixed-depth Drain tree (depth 4). Knowing its rules helps you predict which lines end up together:

- **Token count first.** A line is split on whitespace after masking. Only lines with the same number of tokens can share a pattern.
- **The first 2 tokens are exact keys.** Within a token count, lines are routed by their first and second token, compared exactly. Two lines whose first two tokens differ never share a pattern, however similar the rest is. A leading token that masks to `<*>` (a timestamp, an id) routes through a shared wildcard branch instead.
- **The rest is matched by similarity.** Among the patterns under those two keys, a line joins the most similar one if at least half of its positions match exactly (a similarity threshold of 0.5). Every position that differs becomes `<*>` in the pattern. A line below the threshold starts a new pattern.
- **Quoted strings are masked**, except identifier-like values: a quoted value with no whitespace whose parts (separated by `.`, `:`, `/` or `-`) each start with a letter, such as `'partyRouter.getHistory'` or `"user.created"`, is kept as text because it is usually a name, not a parameter. `'Party not found'`, `'party:123'` and `'404'` are still masked.
- **Generated ids are masked**, including ones attached to a prefix: `party:cmx8strqu01nlnm01462pr2ph` becomes `party:<*>`. A long token counts as a generated id when digits and letters alternate in it at least twice (`cmx8strqu01...`), so names like `sha256WithRSAEncryption` stay literal.
- **Multi-line bodies are mined on their first line.** Stack traces and multi-line object dumps (for example Node's `console.error(obj)`) vary in length from line to line, which used to split one error into many patterns. By default only the first non-blank line is mined; the full body is still stored and shown. A body whose first line is only an opening bracket (pretty-printed JSON) is mined in full. You can switch a stream to mine the full body in the **Pattern mining** section of the stream's settings (**Settings > Organization > Log streams**).

When a pattern generalizes (a fixed token becomes `<*>`), it keeps its identity: its counts, whether it is muted or not stored, severity overrides and the health checks that reference it carry over to the more general template.

```text
tRPC BAD_REQUEST partyRouter.getHistory   ->  tRPC BAD_REQUEST partyRouter.getHistory
tRPC BAD_REQUEST partyRouter.join         ->  tRPC BAD_REQUEST <*>     (same pattern, generalized)
tRPC NOT_FOUND partyRouter.join           ->  tRPC NOT_FOUND partyRouter.join   (new pattern: 2nd token differs)
```

#### Shaping your log lines for good patterns

If you control the format of the lines you ship (in your app, or in an OpenTelemetry Collector `transform` processor), a few habits give you clean, specific patterns:

- **Put the discriminating tokens first.** The first two tokens decide which lines can ever be grouped together, so lead with what tells messages apart: `tRPC BAD_REQUEST partyRouter.getHistory: Party not found` rather than `Error in request handler: tRPC BAD_REQUEST ...`. Put free-form detail (messages, ids) at the end.
- **Keep the token count stable for one kind of message.** A variable-length tail (a list, a free-text reason) splits a message into one pattern per length. Prefer `key=value` pairs or move the variable text to the end of a single field.
- **Do not quote identifiers.** Write `route=partyRouter.getHistory`, not `route="partyRouter.getHistory"`. Identifier-like quoted values are kept, but a quoted value with a space or a digit after a separator (`"party 7"`, `'v-2'`) collapses to `<*>`, so unquoted is the safe default. Quote only free text that really varies.
- **Log one event per line.** If you must send multi-line bodies, put a meaningful summary on the first line, since that is what is mined by default.

### Defining your own patterns

Mined patterns only exist once a matching line has arrived, but you often want to watch for a message **before** it ever happens - a failure you hope never to see, or a heartbeat you expect from day one. You can define patterns yourself, from two places:

- In the **Patterns** tab, choose "New pattern" and paste a sample line (real or hypothetical). Checkstack masks it for you and shows it as a row of clickable tokens: click the parts that vary between lines to turn them into wildcards, and leave the parts that identify the message as fixed text.
- In the **Explore** tab, expand any log line and choose "Create pattern from this line" to start from something that already happened.

While you build, a live preview counts how many recent lines the pattern would match, so you can see immediately whether it is too broad, too narrow, or (for a not-yet-occurring message) correctly matching nothing yet. If the pattern you define already exists as a mined one, it is promoted to a user pattern rather than duplicated - it keeps its history.

User patterns behave like mined ones everywhere (counters, charts, the explorer, health checks) with one difference: they are yours. They never age out, they match with precedence, and they can be deleted from the Patterns tab - unless a health check still references them, in which case the delete is refused and tells you which checks to update first.

### Stop storing noisy patterns

Some patterns are pure noise - an access-log line that masks to almost all
wildcards, a chatty framework heartbeat. Open the "..." menu of such a pattern
on the **Patterns** tab and choose **Stop storing**. This does two things:

- The pattern disappears from the overview's Top patterns card, the pattern
  picker of the search, and the default view of the Patterns tab.
- Its matched lines are **no longer stored as raw log lines**, so they stop
  consuming raw storage and the explorer's per-minute raw budget.

Your numbers stay right: every aggregate keeps counting the
pattern's lines - stream volume, severity totals, the pattern's own occurrence
counters, and any health check or chart pinned to it keep working unchanged.

To store its lines again, show the patterns that are not stored on the Patterns
tab and choose **Store again**. New lines are kept from that moment on. Lines
that arrived in between are gone; only their counts remain.

### Muting patterns

Some patterns are real errors you already know about - a retry loop that logs
`error` on every attempt while a fix is on its way, a dependency that is noisy
but harmless. You still want those lines, but you don't want them to page you.
**Mute** such a pattern (mined or user-authored) from the Patterns tab with the
bell icon. A muted pattern:

- Is still **stored**: its raw lines are kept and searchable in the explorer,
  exactly like any other line.
- Is still **counted and visible**: it keeps its own occurrence counters and
  charts, stays in every listing, and carries a **Muted** badge. Hover the badge
  to see who muted it, when, until when, and why.
- **Stops counting toward alerting**: its lines are excluded from the
  Window metrics collector (`errorCount`, `fatalCount`, `errorRatePerMinute`,
  `totalCount` and the other severity counts), so assertions and anomaly
  detection on those fields ignore them. Its error lines no longer trigger the
  error fast-path or the **Spike** important event.

When you mute, you can add a reason (for example the ticket that tracks the
fix) and pick a duration: until you unmute it, or for 1 hour, 24 hours, 7 days
or 30 days. A timed mute ends on its own; nobody has to remember to unmute.

Muting works from the moment you mute until the moment you unmute (or the mute
expires). It never rewrites history: lines that arrived while the pattern was
muted stay excluded from the error metrics, and lines that arrived before you
muted stay counted. After an unmute, new lines count toward alerting again
immediately.

> [!NOTE]
> A health check that watches **this exact pattern** (a **Pattern occurrence**
> or **Pattern metric** check) keeps evaluating and alerting while the pattern
> is muted. Such a check is an explicit decision to watch that pattern, so a
> mute aimed at stream-wide noise does not silence it. When you mute a pattern
> that checks reference, Checkstack names those checks in a warning so you can
> pause or adjust them if you want them quiet too.

#### Mute or stop storing?

| | Mute | Stop storing |
|---|---|---|
| Raw lines stored | Yes | No |
| Counted in volume, charts and pattern counters | Yes | Yes |
| Counted in error metrics, error rate, anomaly detection | No | Yes |
| Triggers the error fast-path and spike events | No | Yes |
| Listed in the Patterns tab and pickers | Yes, with a **Muted** badge | Only when you show the ones not stored |
| Can expire on its own | Yes | No |

Use **mute** for known errors you want to keep investigating but not be paged
for. Use **Stop storing** for noise you want neither to keep nor to see, while still
counting it toward every metric.

You can mute and unmute patterns from the Patterns tab, through the API
(`setPatternMuted`), or by asking the AI assistant (the `logstream.setPatternMuted`
tool, which always asks for approval unless the conversation runs in auto
mode). Log patterns are not GitOps-managed, so there is no YAML for mutes.
Muting needs the same permission as **Stop storing**: **manage** on the stream.

### Patterns your checks depend on are safe

Any pattern referenced by a health check - user-defined or mined - is protected. It is never removed by retention while the reference exists, and it keeps its identity under memory pressure, so a check watching a pattern cannot silently start reading zero because the pattern was cleaned up behind its back.

## Important events

Alongside the raw explorer, each stream has a timeline of **important events** that summarize notable moments without you scrolling through log lines:

- **New pattern**: a never-before-seen `warn`-or-worse template appeared.
- **Spike**: the count of `error` and `fatal` lines in a single minute crossed a threshold (at least 10, and at least 4 times the trailing 30-minute average). Spikes are deduplicated to at most one per stream every 10 minutes.
- **Silence**: the stream received no lines for 15 minutes.
- **Silence recovered**: lines resumed after a silence.

Clicking an event deep-links into the explorer, pre-filtered to the relevant pattern and time.

## Source tokens

A shipper authenticates to a stream with a **source token**, minted when you add a **push source** on the stream's **Sources** tab. Tokens start with the `ckls_` prefix and are shown in full only once, when the source is created (or when you replace it). Checkstack stores only a hash and a short display prefix, so a token cannot be recovered later; if you lose it, choose **Replace token** in the source's "..." menu and update your shipper. The old token stops working at once.

A source token authorizes ingest to exactly the streams the source is bound to and nothing else. It is not an application API key and carries no read access. Replacing the token, turning the source off or deleting it stops the old token within about a minute. Anyone who can manage a stream can add a push source; replacing the token of an existing one needs the administrator's permission to manage source tokens.

## Who can see and change a stream

A stream you link to systems follows them. A team with any role on a linked system sees the stream. Changing the stream or its links needs the Editor role on **every** linked system (or a role that lets you manage all log streams). When you link a system, the picker only offers systems you can change, because the stream would otherwise become read-only for you. A stream linked only to **Private** systems is hidden from everyone without a team role on one of them. A stream with no linked system uses only the grants given on it directly. See [Teams and access](/checkstack/user-guide/concepts/teams-and-access/#attached-things-follow-the-system).

## Log health checks

A log stream becomes monitored when you attach a **Log stream** health check to a system and assert on its metrics. This check probes nothing. On each interval it reads the stream's pre-aggregated buckets over a window and emits one normal health-check run, so the full pipeline (assertions, state thresholds, anomaly detection, incidents, status pages) works exactly as it does for any other check.

The **Window metrics** collector exposes, over a window of complete minutes, numeric assertable fields including `totalCount`, `fatalCount`, `errorCount`, `warnCount`, `infoCount`, `debugCount`, `errorRatePerMinute`, `secondsSinceLastLog`, `newPatternCount`, and `distinctPatternCount`. The severity counts and the error rate leave out lines of [muted patterns](#muting-patterns). You build assertions on these the same way you would on any collector, for example:

- `errorCount` greater than or equal to `5` over the window.
- `errorRatePerMinute` greater than `2`.

The **Pattern occurrence** collector counts a single chosen pattern over the window and exposes `occurrenceCount` and `minutesSinceLastSeen` (plus the evidence for a failed run: the `pattern`, its latest matching line with credentials redacted, and when it last matched), so you can alert on a specific error template appearing (or on a heartbeat pattern going quiet). To create such a check straight from a pattern, choose **Alert when it appears** on the stream's **Patterns** tab or in the **Logs** tab of **Explore > Logs, metrics and traces**; see [Alert when a log pattern appears](/checkstack/user-guide/guides/alert-on-a-log-pattern/).

### Alert on a message that has not happened yet

The message you most want to alert on is often one you have never seen: a circuit breaker opening, an out-of-memory error, a failover. Mined patterns only exist after a matching line arrives, but a [pattern you define yourself](#defining-your-own-patterns) exists from the moment you save it, so you can build the check today:

1. On the stream's **Patterns** tab, choose **New pattern** and paste a sample line, real or hypothetical. Turn the variable parts into wildcards and keep the words that identify the message. The preview should show 0 matches for a message that has not happened yet.
2. Create a **Log stream** health check, pick the stream under General, and add the **Pattern occurrence** collector. Your pattern is listed first, marked **(custom, not seen yet)**.
3. Add the assertion `occurrenceCount` equals `0`. Assertions describe the healthy state, so the check stays healthy while the message is absent and turns unhealthy in the window where it first appears.

A custom pattern matches a line only when the line has the same number of tokens and every fixed token is equal, after the same masking ingestion applies. Build it from a realistic full line (the first line of the body, unless the stream mines the full body), not from a fragment. Until the pattern first matches, `minutesSinceLastSeen` counts from when you created it.

The AI assistant and MCP clients follow the same path: `logstream.maskLine` turns a sample line into a template, `logstream.testPattern` previews it, `logstream.createPattern` saves it and returns the pattern id, and `healthcheck.propose` drafts the check with that id. For example:

```json
{
  "name": "Circuit breaker opened",
  "strategyId": "logstream.logstream",
  "config": { "streamId": "<stream id>" },
  "intervalSeconds": 60,
  "collectors": [
    {
      "id": "circuit-breaker",
      "collectorId": "logstream.pattern-occurrence",
      "config": { "patternId": "<id returned by createPattern>" },
      "assertions": [
        { "field": "occurrenceCount", "operator": "equals", "value": 0 }
      ]
    }
  ]
}
```

The **Pattern metric** collector goes one step further: it asserts on the **numbers inside** a pattern's lines. Every `<*>` wildcard in a template is a variable, and when the values at a position are numeric, Checkstack aggregates them per minute. Pick a pattern, pick which variable to measure (the picker shows recent sample values for each position), and assert on the window's average, minimum, maximum, or sample count. For example, with the pattern:

```text
Request GET /api/items/<*> completed in <*> ms
```

choose the second variable and assert `maxValue` less than `50` - the check goes unhealthy as soon as any request in the window took 50 ms or longer. Pair value assertions with `sampleCount` greater than `0` when a window without data should not count as passing. This turns ordinary, unstructured log lines into performance metrics without changing how your application logs.

### Absence (a silent stream)

Absence is asserted directly, not configured as a separate mode. The window collector reports `secondsSinceLastLog`, the whole seconds since the stream last received any line. Assert `secondsSinceLastLog` less than `600` to go unhealthy when a stream has been silent for 10 minutes. For a stream that has never received a line, this value counts from when the stream was created, so an absence assertion is meaningful from day one rather than reading as a misleading sentinel.

### Evaluation cadence and the error fast-path

You set the check's **interval** as the evaluation cadence (60 seconds is a good default). The window defaults to that interval and always covers complete minutes, so a partially-filled current minute never skews the metric.

Between scheduled ticks, an **error fast-path** reacts to bursts within seconds. When an ingest flush commits `error` or `fatal` lines, Checkstack enqueues an immediate re-evaluation of the checks that reference the stream, debounced to at most one extra evaluation per assignment every 15 seconds. You get near-real-time reaction to an error surge without running the check more often on quiet streams.

## Retention

Each stream has its own retention policy, editable in its settings. The defaults are:

| Tier | Default retention |
|------|--------------------|
| Raw lines | 3 days |
| Minute-grain aggregates | 48 hours (then rolled up to hourly) |
| Hourly aggregates, patterns, important events | 90 days |

Minute buckets are folded into hourly buckets before they expire, so long-range charts survive even after the minute detail is gone. Raw lines age out on their own shorter schedule, and patterns are forgotten only once all of their aggregates have also aged out.

In **Explore > Logs, metrics and traces**, select a pattern to open the **Linked to the selected pattern** panel next to its lines. It shows a trace one of the pattern's lines belongs to (with how many log lines that trace has), the systems the stream is linked to, and a link to their metrics. The number on the **Logs** tab counts the lines of the selected time range, or only the errors when there are any, see [Tabs](/checkstack/user-guide/concepts/signals-explorer/#tabs).
