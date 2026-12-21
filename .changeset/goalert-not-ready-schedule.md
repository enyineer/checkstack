---
"@checkstack/oncall-goalert-backend": patch
---

A GoAlert schedule whose rotation was created seconds ago no longer reads as "nobody on call". For a few seconds GoAlert answers such a schedule with zero-length shifts only; Checkstack took that for an empty schedule and kept the empty answer in the shared cache for a minute, so a schedule that had just been connected or switched showed no one on call (and could not route a page) until the entry expired. The connection now reports "GoAlert has not finished setting up this schedule yet", which is not cached, and the next read gets the real shifts. A schedule with no coverage still reads as empty.
