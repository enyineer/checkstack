---
"@checkstack/problems-backend-api": minor
"@checkstack/problems-backend": minor
---

Plugins can close a problem that nothing watches anymore.

The problem handle has two new methods: `closeActive({ key, reason })` closes the open problem of a key at once and keeps the reason, and `listActiveKeys()` returns the keys of all open problems of the kind.
