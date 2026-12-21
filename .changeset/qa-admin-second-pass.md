---
"@checkstack/common": patch
"@checkstack/auth-frontend": patch
"@checkstack/auth-common": patch
"@checkstack/announcement-frontend": patch
"@checkstack/api-docs-frontend": patch
"@checkstack/queue-frontend": patch
"@checkstack/queue-memory-backend": patch
"@checkstack/storage-frontend": patch
"@checkstack/storage-backend": patch
"@checkstack/storage-local-backend": patch
"@checkstack/outbound-proxy-frontend": patch
"@checkstack/usage-reporting-frontend": patch
"@checkstack/satellite-frontend": patch
"@checkstack/pluginmanager-frontend": patch
"@checkstack/secrets-frontend": patch
---

Second admin polish pass.

- Auth pages (sign in, register, reset, consent, errors) share one card heading; sign-in errors say it once.
- Team members have text actions ("Make manager", "Remove") and the list grows instead of scrolling; role editor summary and capability order read better.
- Announcement dates use the shared picker; the list columns carry text beside their icons.
- Queue jobs show a readable queue name instead of a truncated id; the memory queue's test-only delay setting is advanced and plainly worded.
- Storage, outbound network, usage reporting, plugin install and satellite pages lose deployment jargon and duplicate text.
