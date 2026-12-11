---
"@checkstack/ui": patch
"@checkstack/common": patch
---

`DurationInput` ignores an empty unit choice from its select. Inside a form the select could report an empty value while the form seeded its defaults, which wiped the value (the GitOps provider editor opened with an empty "Sync every"). The sandbox policy's "When a layer can't be enforced" and "Network egress" descriptions are plain sentences now; the choices carry their own labels.
