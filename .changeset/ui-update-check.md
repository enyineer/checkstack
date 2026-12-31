---
"@checkstack/updates-common": minor
"@checkstack/updates-backend": patch
"@checkstack/updates-frontend": patch
---

The update check retries a failed daily check and keeps showing the last successful result, with the new `lastError` status field for the failure. "Update available" disappears as soon as the instance runs that version. The check reads further release pages until it finds a stable release, and says "unknown" instead of "up to date" when it finds none.
