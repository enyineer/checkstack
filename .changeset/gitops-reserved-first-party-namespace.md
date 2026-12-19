---
"@checkstack/common": minor
"@checkstack/backend": minor
"@checkstack/gitops-backend": minor
---

GitOps kind names stay unqualified, but first-party names are reserved. The plugin loader sets `PluginMetadata.firstParty` from the package it loaded (a plugin cannot set it itself). A third-party plugin cannot register a kind named like a first-party kind (same name or a lookalike), may extend any kind only under its own namespace (its plugin id, optionally followed by a hyphenated suffix), and cannot use a namespace that reads like a first-party namespace or equals a field of the kind's own spec. A name a first-party plugin claims after a third-party plugin took it goes to the first-party plugin and the host logs a warning.
