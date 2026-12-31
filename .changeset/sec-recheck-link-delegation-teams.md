---
"@checkstack/auth-backend": patch
---

A delegated user manager can no longer approve an account link request onto, or vouch for the email address of, a user who belongs to or manages a team the manager is not part of. The delegation check now compares team memberships and team management as well as access rules, so a team owner's grants cannot be taken over through a linked identity. `decideLinkRequests` now requires the delegation check (no allow-all default); the break-glass CLI passes an explicit `allowAnyLinkTarget`.
