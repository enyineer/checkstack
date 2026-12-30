---
"@checkstack/tracestream-backend": patch
---

Deleting a trace stream also removes data that another pod was still writing.
Data left behind by earlier deletions is removed automatically.
