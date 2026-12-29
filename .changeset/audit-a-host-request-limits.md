---
"@checkstack/backend": patch
"@checkstack/backend-api": major
"@checkstack/ai-backend": patch
"@checkstack/auth-ldap-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/voice-twilio-backend": patch
---

Requests are held to a size limit that fits what they carry.

- Every path accepts a request body of up to 5 MiB unless it declares another limit. Before, `/api` accepted 128 MiB and `/rest` up to the upload ceiling. A larger body gets `413 Payload Too Large`.
- Plugin uploads, speech uploads and telemetry ingestion keep their higher limits. The LDAP sign-in form accepts 64 KiB, chat platform callbacks 256 KiB and Twilio webhooks 64 KiB.
- The MCP server answers a request without a valid token before it reads the body, so that answer carries no request id.
- `/rest` responses carry the same security headers as `/api` responses.

BREAKING CHANGES:
- A raw handler registered with `rpc.registerHttpHandler` accepts 5 MiB (`DEFAULT_MAX_REQUEST_BODY_BYTES`) instead of 128 MiB. Pass `maxBodyBytes` for a route that takes more.
