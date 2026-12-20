---
"@checkstack/healthcheck-backend": patch
---

The run-capture store no longer drops images silently: a picture past the count or byte cap, an unreadable entry, and a picture the producer could not take are each stored as an `imageOmitted` capture section with the reason, so the run viewer shows a placeholder tile instead of a shorter strip.
