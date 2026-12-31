---
"@checkstack/usage-ingest": patch
"@checkstack/usage-reporting-common": patch
"@checkstack/usage-reporting-backend": patch
---

Usage reports name only the built-in queue and cache backends; any other is sent as `other`. The public statistics publish rarely reported sizes only as one number of installations, and only from 5 installations up.
