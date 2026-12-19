---
"@checkstack/anomaly-backend": patch
---

Fix: the embed widgets of this plugin read record data with the service client, so a viewer of a readable system also saw records Checkstack's own UI hides from them (for example a team-private incident or maintenance window, or a problem of a kind they may not read). They read as the viewer now, so the plugin's own read filter applies.

`anomaly.activeOverview` narrows to the request's environment. A viewer without the anomaly read rule is denied rather than shown an empty list.
