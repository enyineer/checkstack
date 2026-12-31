---
"@checkstack/problems-common": minor
"@checkstack/problems-backend": patch
"@checkstack/problems-frontend": patch
"@checkstack/slo-backend": patch
"@checkstack/healthcheck-frontend": patch
---

Problem page fixes found in the 1.0 browser verification:

- The header no longer shows a system's "Down" / "Up" word next to every problem (a recovering problem read "Down", a closed one "Up"); the state pill (Open, Recovering, Flapping, Closed) says it.
- A recovery time of 0 reads "Closes as soon as it is reported fixed" instead of "0s healthy before it closes", and a closed problem that flapped no longer promises "It closes after ... without failing".
- The health-check evidence renders without its own heading and card, so "When it opened" no longer appears twice, one card nested in another.
- A problem summary is plain text everywhere it is shown. The platform strips inline markdown (`**bold**`, `__bold__`, `` `code` ``) from every reported summary (new `plainProblemSummary` in `@checkstack/problems-common`), and the SLO breach summary no longer contains `**System**`; its notification body still bolds the system.
