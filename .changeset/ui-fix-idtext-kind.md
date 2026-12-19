---
"@checkstack/ui": patch
---

`IdText` takes a `kind` (`quote` by default, `key` for a human-readable key that is never a UUID). The id-leak guard flags a UUID inside a `key`.
