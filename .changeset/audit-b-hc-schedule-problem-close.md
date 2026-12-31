---
"@checkstack/problems-backend-api": minor
"@checkstack/problems-backend": minor
"@checkstack/anomaly-backend": patch
---

Plugins can close a problem that nothing watches anymore.

The problem handle has two new methods: `closeActive({ key, reason, story? })` closes the open problem of a key at once and keeps the reason, and `listActiveKeys()` returns the keys of all open problems of the kind.

A problem closed this way does not count as recovered. When you pause a failing health check and it fails again after you resume it, a new problem opens, sends its "opened" message and pages on-call, instead of the old problem coming back as "On and off". The same is true when you turn anomaly detection off and on again: the problem now closes at once and the next anomaly is a new problem.
