---
"@checkstack/auth-saml-backend": patch
"@checkstack/backend": patch
---

SAML sign-in answers at its documented addresses again (`/api/auth-saml/saml/login`, `/saml/acs` and `/saml/metadata`). They were registered without a slash and could not be reached. The platform now adds a missing slash itself.
