---
"@checkstack/satellite": patch
"@checkstack/satellite-common": minor
"@checkstack/healthcheck-execution": patch
---

Satellites run your checks more reliably:

- An edited check runs with its new settings at once, and unchanged checks keep their rhythm. Before, an edit could go unnoticed until the satellite restarted.
- A check that hangs is stopped after its timeout and reported as failed, and the same check never runs twice at once.
- A dead connection is noticed within a minute, and the satellite connects again.
- Results are kept until the server confirms them, so a connection that drops no longer loses them.
- Checks that start together no longer all start in the same moment.
- A check stored by an older version runs with its settings brought up to date.
