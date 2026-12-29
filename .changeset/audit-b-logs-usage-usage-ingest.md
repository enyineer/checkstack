---
"@checkstack/usage-ingest": patch
---

The service behind the anonymous usage statistics stays within its memory however many reports it holds: it reads them page by page and keeps only counts.

The daily job deletes reports older than 90 days even when that day's statistics could not be computed. At most 1000 new installations are accepted per day; installations that reported before are not affected.
