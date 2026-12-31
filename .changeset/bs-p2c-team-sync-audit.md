---
"@checkstack/auth-common": minor
"@checkstack/auth-frontend": patch
---

The identity audit trail records a directory team sync apply.

- `@checkstack/auth-common`: the `team-sync-applied` action, written through the existing `auth.recordIdentityAuditEvent` (a Backstage team sync apply appends one entry with the acting admin and what it did).
- `@checkstack/auth-frontend`: the audit list labels the new action "Applied a directory team sync".
