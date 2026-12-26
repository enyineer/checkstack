---
"@checkstack/notification-teams-backend": patch
"@checkstack/notification-pushover-backend": patch
"@checkstack/notification-webex-backend": patch
---

Export the strategy instance (`teamsStrategy`, `pushoverStrategy`, `webexStrategy`) from the internal test exports so the new vendor-contract integration tests can drive the real strategy. No behavior change.
