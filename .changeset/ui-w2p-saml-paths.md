---
"@checkstack/auth-saml-backend": patch
"@checkstack/backend": patch
"@checkstack/auth-backend": patch
"@checkstack/auth-ldap-backend": patch
---

SAML sign-in answers at its documented addresses again (`/api/auth-saml/saml/login`, `/saml/acs` and `/saml/metadata`). They were registered without a slash and could not be reached. The platform now adds a missing slash itself.

A sign-in method nobody has set up yet answers as turned off instead of with a technical message, and the SAML metadata can be downloaded before the identity provider is entered.
