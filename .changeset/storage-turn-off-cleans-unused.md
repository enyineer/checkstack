---
"@checkstack/storage-backend": patch
"@checkstack/storage-common": patch
---

Turning large-file storage off no longer waits for the 24-hour clean-up grace period: files no feature references any more (for example a speech engine upload whose engine was uninstalled) are deleted first, and only files a feature still uses block it. The clean-up also treats a file exactly as old as the grace period as eligible.
