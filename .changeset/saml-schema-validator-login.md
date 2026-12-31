---
"@checkstack/auth-saml-backend": patch
---

Fix SAML sign-in failing at the assertion consumer service for every identity provider: samlify refuses to parse a login response until a schema validator is registered, and none was. A real validator is now registered (`@authenio/samlify-node-xmllint`, libxml2 compiled to JavaScript, no Java or native binary): every SAML document is validated against the SAML 2.0 protocol, assertion, xmldsig and xmlenc schemas before it is read, which rejects signature-wrapping and malformed-assertion documents (duplicated Signature, unexpected elements, wrapped assertions). Signature, issuer, audience and time-condition checks are unchanged. The setup test now also fails with a plain message when the identity provider's metadata requires signed sign-in requests (Keycloak's default) and Sign requests is off or the private key is missing, instead of leaving `/saml/login` to fail. Found by the new real-protocol test against Keycloak.
