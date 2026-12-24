---
"@checkstack/healthcheck-frontend": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/incident-frontend": minor
"@checkstack/incident-backend": minor
"@checkstack/maintenance-frontend": minor
"@checkstack/maintenance-backend": minor
"@checkstack/announcement-frontend": patch
"@checkstack/frontend": minor
---

The blocks of a public status page say each status once, with its own word and sign, keep numbers in line and wrap long names on a phone. Incidents and maintenances list the affected systems by the names the page shows, never by an id. The uptime block shows the current status and the days it covers, and a group is "Partial outage" when only some of its systems are down.

The public page loads the parts it needs again when a first try failed, instead of staying without its blocks.

A bar of the uptime block is one whole UTC day with today included, so it carries the right date. The block layout follows the width of the block, also in the narrow preview of the builder. The update category "Health & status changes" is called "Status changes".
