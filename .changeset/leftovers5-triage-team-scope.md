---
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/triage-frontend": patch
---

A team member with a grant on a system and no global `triage.issues.read` rule now gets the Home task strip (`getMyTasks`), the signed-in wall (`getWall`) and snooze for the systems its teams can read, gated exactly like the Home queue. `getMyTasks` returns `systemTaskCounts` and `getWall` returns `systemStatuses` (both keyed by system id) so the contract can strip unreadable systems; snooze and unsnooze are decided per system (`parent` on `catalog.system`).
