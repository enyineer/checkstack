---
"@checkstack/auth-ldap-backend": patch
"@checkstack/auth-saml-backend": patch
---

LDAP no longer reports an unreachable directory as a wrong password. SAML allows
the identity provider's clock to differ by one minute.
