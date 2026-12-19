---
"@checkstack/oncall-backend": minor
---

On-call policy warnings count team Responder grants. A person a policy reaches is no longer reported as unable to operate pages when they hold a team grant at the operate level (Responder or higher) on a system, not only when they hold the global page operate rule. The check is by type (`auth.hasAnyTypeGrant` with action `operate`), because a policy being written is not attached to systems yet; `policy-warnings.test.ts` pins a global holder, a team Responder and neither.

No breaking changes.
