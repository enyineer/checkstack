---
"@checkstack/healthcheck-backend": patch
---

The entity-card and entity-section "Health" widgets render the status as the
toned badge itself (from the item's `badge` + `tone`) instead of a stray neutral
"Health" badge above a separate status line.
