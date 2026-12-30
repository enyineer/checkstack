---
"@checkstack/auth-backend-api": minor
"@checkstack/auth-ldap-backend": patch
---

The LDAP sign-in accepts a form only from the Checkstack login page; a request sent by a page of another website is refused. Custom sign-in plugins get the same check: `isForeignSignInRequest` of `@checkstack/auth-backend-api`.
