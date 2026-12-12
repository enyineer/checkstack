---
"@checkstack/secrets-frontend": patch
---

The secrets list and detail routes open with `secrets.read` (the list reads are type-scoped on read); write controls stay gated per secret.
