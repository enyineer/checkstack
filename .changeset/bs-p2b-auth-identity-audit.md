---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
---

Identity audit from another plugin (phase P2b).

- `auth.recordIdentityAuditEvent` (service) appends one identity change to the durable audit trail, so a plugin that changes an identity through its own store (a Backstage admin-mapped link) shows up in `auth.getIdentityAuditLog` with everything else.
- Two new audit actions: `channel-identity-vouched` and `channel-identity-disconnected`.
