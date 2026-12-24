---
"@checkstack/problems-common": major
"@checkstack/problems-backend": minor
"@checkstack/automation-common": patch
"@checkstack/healthcheck-common": minor
"@checkstack/anomaly-common": patch
"@checkstack/anomaly-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/gitops-common": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-common": patch
"@checkstack/integration-webhook-backend": patch
"@checkstack/integration-webhook-common": patch
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/queue-backend": patch
"@checkstack/queue-common": patch
"@checkstack/satellite-backend": patch
"@checkstack/satellite-common": patch
"@checkstack/script-packages-backend": patch
"@checkstack/script-packages-common": patch
"@checkstack/slo-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/tracestream-backend": patch
---

The story of a problem carries typed values. A time follows the clock of the reader, and a problem says "getting worse" only when a value says so. The steps of the timeline read as sentences ("Again, 3 times so far", "From warning to critical", "Ada is handling it"). `listProblems` takes `search`, which looks at the title and at the name of the system. A run explanation says which way a measured value breaks its rule (`measured`).

Problems that are already stored stay readable: a value that was saved as text shows as it is.

BREAKING CHANGES:

- A reporter sends a fact as `StoryFactInput`, whose `value` is a `MeasuredValue` or text. A stored `StoryFact` keeps the text in `value` and has the typed value in the new, optional `measured`; `storyFactValue` returns the better one. The values in `StoryDiff` are a `MeasuredValue` or text: show them with `formatMeasuredValue` from `@checkstack/ui`.
- `StoryDiff.trend` is absent when nothing measured tells whether a problem got worse or better. It was "same" before. Set `worseWhen` on a fact to give it a trend.
- The `note` of the problem events has new texts. Automations that compare `trigger.payload.note` with an old text need the new one, or better `trigger.payload.severity` and `trigger.payload.flapCount`.
- The state `flapping` is called "On and off" on screen. The value in the API is the same.
