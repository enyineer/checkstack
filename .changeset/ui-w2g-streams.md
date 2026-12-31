---
"@checkstack/telemetry-common": major
"@checkstack/telemetry-frontend": major
"@checkstack/logstream-common": major
"@checkstack/logstream-frontend": major
"@checkstack/metricstream-common": major
"@checkstack/metricstream-frontend": major
"@checkstack/tracestream-common": major
"@checkstack/tracestream-frontend": major
"@checkstack/catalog-frontend": major
---

Logs, metrics and traces share one set of pages and one set of plain words.

- The page is called **Logs and metrics** in the menu. Its tabs count what they found, and only the problems when there are any: "54 errors" instead of "54/9201". Metrics are counted by name, like the list below them.
- The three stream lists look and work the same. The pages of a stream follow the time range of the top bar.
- The Settings tab of a stream has one save bar for all of its sections, linked systems included. The share of lines or traces to keep is a percentage. Stored values stay as they are.
- "New stream" starts empty every time, and the source editor can create the missing stream on the spot.
- A new or replaced source token or webhook secret shows once, in the same dialog as every other secret.
- A source says Working, Not working, Off or No data yet, with the full error one click away. A source whose plugin is gone can still be deleted.
- A log pattern is "not stored" instead of hidden: **Stop storing** and **Store again**.
- A step of a trace explains its kind in words.

BREAKING CHANGES:

- `SignalsTabCount` is `{ count, label, problem? }` instead of `{ total, problems? }`, and `toSignalsTabCount` takes the nouns.
- `StreamSystemLinksSlot` hands its filler a draft: `savedSystemIds`, `systemIds` and `onSystemIdsChange` replace the link rows and the save callback. `StreamLinkedSystems` must be used inside `StreamSettingsPage`.
- `StreamSettingsSchemaForm` has no save button of its own. It reports to `StreamSettingsPage`.
- A stream plugin contributes its "New stream" dialog to the new `CreateStreamSlot`.
- `useStreamEnvironmentColumn` is gone. A stream list is a `StreamListPage`, which has the column.
- `StreamDangerZone` takes `keeps` ("log lines and patterns") instead of `owned` and `description`.
