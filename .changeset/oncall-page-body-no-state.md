---
"@checkstack/oncall-backend": patch
---

On-call page notifications no longer claim "Nobody has acknowledged this yet": the body is written once at send time and stayed wrong in the inbox after the page was acknowledged. A guard test keeps state claims out of on-call notification bodies.
