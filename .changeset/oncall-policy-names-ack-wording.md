---
"@checkstack/oncall-common": patch
"@checkstack/oncall-backend": patch
"@checkstack/oncall-frontend": patch
"@checkstack/voice-frontend": patch
---

Fix three on-call and voice UI wording bugs. The escalation policy editor now shows the name of every saved person target (`getPolicy` returns a `people` list resolved in one lookup; a deleted user shows "Unknown person", schedules and teams never fall back to a raw id). The page timeline words acknowledgements like the pages list ("acknowledged on a phone call") instead of printing the raw source. The speech library badge for engines that run on your servers now reads "Runs on your servers" so it no longer contradicts the "Not installed" status.
