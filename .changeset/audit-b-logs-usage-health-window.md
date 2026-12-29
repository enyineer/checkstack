---
"@checkstack/logstream-backend": patch
---

Log health checks count the whole window.

A check whose window reaches further back than the per-minute counts are kept now reads the older part from the hourly counts. It saw only the newer part before. A log stream check with such a window can report higher counts than it did.
