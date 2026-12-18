---
"@checkstack/outbound-proxy-backend": minor
---

Owns the pinned-artifact registry (`createPinnedArtifactRegistry`) that used to live in the contract package. Behaviour is unchanged: provider ids are `<pluginId>.<id>`, a duplicate throws naming both plugins and an uninstalled plugin's providers leave.
