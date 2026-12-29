---
"@checkstack/maintenance-common": patch
"@checkstack/maintenance-backend": patch
---

Moving a running maintenance to a later start stops it from holding back alerts until then, and changing a completed maintenance so that it ends in the future runs it again. Both are recorded on its timeline, and editing or deleting older timeline entries does not bring the old start or end back. Followers are told when a reopened maintenance starts again.
