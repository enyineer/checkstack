---
"@checkstack/automation-backend": patch
"@checkstack/automation-common": minor
---

An `Automation` file no longer needs `spec.name`. The automation is named by `metadata.title` (or `metadata.name`), like every other kind. A file that still has `spec.name` keeps working; the value is ignored.
