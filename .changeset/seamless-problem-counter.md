---
"@checkstack/problems-backend": patch
---

A problem no longer gets stuck open. When a responder was assigned at the same moment the failing check reported again, the problem could not be updated or closed any more, and every report of the check failed with "already exists". Problems a release candidate left in this state recover with the next report.
