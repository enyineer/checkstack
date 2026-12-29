---
"@checkstack/backend": patch
---

A `GET` request to a procedure under its name from 0.x can only read. A `GET` that would change something is refused with `405`, as it already was under the current names. Use `POST` for those calls.
