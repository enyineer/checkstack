---
"@checkstack/auth-saml-backend": patch
---

A SAML Connect now completes only with the assertion that answers the AuthnRequest its own browser sent. `/saml/login` pins the request ID in the HttpOnly Connect binding cookie, and the ACS requires exactly one assertion whose `SubjectConfirmationData` `InResponseTo` (inside the signed assertion) matches it, so an attacker who learned an in-flight Connect token can no longer auto-post their own assertion into the victim's browser to link their identity. Ordinary SAML sign-in, including IdP-initiated SSO, is unchanged.
