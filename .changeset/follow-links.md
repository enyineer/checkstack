---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-frontend": minor
"@checkstack/catalog-common": patch
"@checkstack/incident-common": patch
"@checkstack/maintenance-common": patch
"@checkstack/healthcheck-common": patch
"@checkstack/satellite-common": patch
"@checkstack/slo-common": patch
"@checkstack/ai-backend": patch
---

Settings > Following links each item to its page and gives every row the full Follow menu (alert types, importance, mute, unfollow) instead of a lone Unfollow / Unmute button. Rows are grouped under plural headings ("Systems", "Health checks"), names sorted.

A notification target may declare `linkOf: (resourceKey) => path`; it is stored as a template (new nullable `link_template` column) and returned as `href` by `listMyFollows`. Every built-in target declares one. The docs index is regenerated for the updated follows pages.
