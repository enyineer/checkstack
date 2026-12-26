---
"@checkstack/maintenance-backend": patch
---

Fix: the embed widgets of this plugin read record data with the service client, so a viewer of a readable system also saw records Checkstack's own UI hides from them (for example a team-private incident or maintenance window, or a problem of a kind they may not read). They read as the viewer now, so the plugin's own read filter applies.

The maintenance widgets also derive a window's status from its time window (in progress between its start and end unless it was completed or cancelled) instead of the stored status, which lags until the background job runs.
