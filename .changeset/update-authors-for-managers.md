---
"@checkstack/incident-backend": patch
"@checkstack/incident-common": patch
"@checkstack/maintenance-backend": patch
"@checkstack/maintenance-common": patch
"@checkstack/announcement-backend": patch
"@checkstack/announcement-common": patch
---

Only people who may see the internal side of an incident or a maintenance (they manage it or hold the "View internal updates" rule) are told who wrote an update. Everyone else gets updates without `createdBy` and `createdByName`, except on their own updates. `getActiveAnnouncements` returns an empty `createdBy` unless the caller manages announcements.
