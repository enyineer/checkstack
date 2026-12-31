---
"@checkstack/problems-backend": patch
---

Fix: the embed widgets of this plugin read record data with the service client, so a viewer of a readable system also saw records Checkstack's own UI hides from them (for example a team-private incident or maintenance window, or a problem of a kind they may not read). They read as the viewer now, so the plugin's own read filter applies.

`problems.openOverview` now names each problem's readable system (`systems`), lists the instance-level problems that belong to no system when the viewer may read their kind, and narrows to the request's environment.
