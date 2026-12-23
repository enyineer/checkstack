---
"@checkstack/auth-backend-api": minor
"@checkstack/auth-ldap-backend": patch
"@checkstack/auth-saml-backend": patch
---

A failed LDAP or SAML sign-in no longer shows connection or library errors, which could name internal hosts. The person reads the reason when there is one to know, such as "Registration is disabled", otherwise a plain sentence; the details are in the server log.

Plugin authors: use `signInErrorMessage({ error, fallback })` with `redirectToAuthError`, and throw `SignInRefusedError` for a reason the person may read.
