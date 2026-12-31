---
"@checkstack/auth-backend-api": minor
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/auth-github-backend": patch
"@checkstack/auth-ldap-backend": patch
"@checkstack/auth-saml-backend": patch
---

A sign-in method itself decides whether it is set up, like a notification channel does. A strategy can declare `isConfigured({ config })`, and `auth.getStrategies` returns the answer as `configured`. The list of sign-in methods no longer guesses from the filled-in fields: LDAP with only its example server, SAML without an identity provider and GitHub without its app count as "Not set up", even when they are switched on.

Refused LDAP sign-ins now say "Username or password is not right." and the setup and sign-up refusals of the server say what to do next.
