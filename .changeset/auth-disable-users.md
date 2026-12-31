---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/ui": minor
"@checkstack/common": minor
---

Administrators can disable and enable user accounts. A disabled account cannot
sign in by any method, and its sessions, API tokens and connected AI tools stop
working at once. They can also see and revoke another user's API tokens. Both
are recorded in the identity audit log. `getUsers` leaves disabled accounts out
unless `includeDisabled` is set.
