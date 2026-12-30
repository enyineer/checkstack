---
"@checkstack/incident-common": minor
"@checkstack/incident-backend": patch
"@checkstack/incident-frontend": patch
"@checkstack/maintenance-common": minor
"@checkstack/maintenance-backend": patch
"@checkstack/maintenance-frontend": patch
---

Leave finished incidents and maintenances as they are. Resolving a resolved incident or completing a completed maintenance changes nothing and sends nothing, and a bulk action reports these as already finished. Completing a canceled maintenance is refused.

Two people editing the same incident or maintenance at the same time no longer lose history entries. A public status page now shows when an incident was resolved, not when it was last edited.

A status change can be removed from an update, and a link label can be cleared. A maintenance can no longer be saved with an end before its start. Bulk actions work with more than 200 selected entries.
