---
"@checkstack/auth-backend": minor
"@checkstack/auth-common": minor
"@checkstack/auth-ldap-backend": minor
---

Only an administrator can change the settings of an external sign-in method (LDAP, SAML, GitHub or another provider). Somebody with **Manage sign-in settings** can still switch methods on and off.

Changing the LDAP server URL asks for the bind password again, for a connection test and for a save. A stored password is never sent to a server it was not entered for. The same password can be entered again, and a stored CA certificate is asked for too.

An administrator can save a sign-in method again when its stored settings can no longer be read, for example after a changed encryption key. The secret has to be entered again.
