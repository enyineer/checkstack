---
"@checkstack/auth-backend": patch
"@checkstack/auth-frontend": patch
"@checkstack/auth-common": patch
---

A password an administrator set for a new user can no longer turn into the real person's access. The account stays in a bootstrap state (`user.admin_set_password`) until the real person takes it over: an invite's first external sign-in, an approved link request (by an administrator or by the owner with a code), or directory role sync adding roles. The takeover revokes every credential the account had: the password and other sign-in methods, every session, personal access tokens, OAuth grants, and OAuth clients the account registered. Changing or resetting the password no longer ends the bootstrap state, a bootstrap session cannot Connect another sign-in method, and owner code approval for such an account only goes to its verified email. Migration 0021 marks users invited before this release (an invite with a password) as bootstrap accounts; 0022 drops the old fingerprint column.
