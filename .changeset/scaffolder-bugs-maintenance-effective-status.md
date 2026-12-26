---
"@checkstack/maintenance-backend": patch
---

Fix: a maintenance window whose start time had passed was still reported as Scheduled until the per-minute status job flipped it (longer when the job was delayed). Reads now derive the status from the window: in progress between start and end, completed after the end, and Cancelled stays cancelled. The list status filter, the active-window reads (system status, notification suppression, outcome conditions) and the per-system list use the same effective status; it depends only on the stored row and the clock, so every pod answers the same. The job still stores the transition and fires its side effects.
