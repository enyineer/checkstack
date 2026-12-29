---
"@checkstack/backend": patch
"@checkstack/backend-api": minor
"@checkstack/auth-backend": patch
"@checkstack/auth-saml-backend": patch
"@checkstack/auth-ldap-backend": patch
---

Requests are held to a size limit that fits what they carry.

- An API procedure accepts a request body of up to 5 MiB, on `/api` and on `/rest`. Before, `/api` accepted 128 MiB and `/rest` up to the upload ceiling. A larger body gets `413 Payload Too Large`.
- Sign-in endpoints accept 5 MiB and the LDAP sign-in form 64 KiB.
- Plugin uploads, speech uploads, the chat, the MCP server and telemetry ingestion keep their limits. A plugin that registers a raw HTTP handler keeps the 128 MiB default and can set its own `maxBodyBytes`, higher or lower.
- `@checkstack/backend-api` exports `DEFAULT_MAX_PROCEDURE_BODY_BYTES`.
- `/rest` responses carry the same security headers as `/api` responses.
