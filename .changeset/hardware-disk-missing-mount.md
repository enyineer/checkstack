---
"@checkstack/collector-hardware-backend": patch
---

The disk collector no longer crashes with a `TypeError` when the configured mount point does not exist. `df` prints nothing on stdout in that case and the parser read a missing column; it now reports zero usage with filesystem "unknown", so assertions (for example `usedPercent`) decide the health.
