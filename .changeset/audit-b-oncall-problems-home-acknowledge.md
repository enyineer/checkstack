---
"@checkstack/triage-common": minor
"@checkstack/triage-backend": patch
"@checkstack/triage-backend-api": patch
"@checkstack/oncall-backend": patch
---

Answering one on-call alert no longer answers the other alerts of the same system.

**Acknowledge** on Home answers the alerts of the system that were open at that moment and that you may answer: those sent to you, and all of them when you may respond to on-call alerts of the system. The `triage.system.acknowledged` hook says in `source` whether somebody acknowledged on Home (`home`) or answered an alert (`alert`).
