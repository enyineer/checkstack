---
"@checkstack/automation-common": minor
"@checkstack/automation-backend": minor
"@checkstack/automation-frontend": minor
---

Explain structured automation conditions part by part. "Check an event" and a run's "What happened" panel now break all / any / not, numeric, time and system state conditions into clauses with the actual and expected value of each part, instead of a bare pass or fail. A time part names the clock and timezone it used; a state part shows the system's status and how long it held it. Explanation clauses gain optional `expected`, `detail` and `depth` fields (additive), and the run page and event check indent nested parts under their group. The explainer shares its leaf checks with the dispatch evaluator, so the two cannot disagree. A condition step that stops a run now records the values it read (redacted) and the time it checked on its step result, so a finished run is explained as the step saw it. Older steps fall back to the run's saved scope while it is kept (so `variables.*` are what the run saw), otherwise from a live health read through the same enrichment dispatch uses, and each part says which source it used.
