---
"@checkstack/dependency-frontend": patch
---

The system Dependencies tab, panel and rail section are gated on the `listSystemDependencies` procedure itself instead of the unrelated dependency map rule; the status read is gated on its own rule.
