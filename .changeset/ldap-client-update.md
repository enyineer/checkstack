---
"@checkstack/auth-ldap-backend": patch
"@checkstack/test-utils-backend": patch
---

The LDAP sign-in uses the same LDAP client version (`ldapts` 9.3.6) as the LDAP health check. A malformed answer of the directory now fails the sign-in with an error.
