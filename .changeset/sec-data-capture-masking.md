---
"@checkstack/healthcheck-backend": patch
---

Mask secrets in satellite run captures exactly like local runs. Captures are now built in one place (`postProcessCollectorResult`), which masks every secret of the check (strategy and collector config secrets, resolved secret environment variables) out of the result, the failure message and the capture before storing them, so a secret the target echoes back is never stored, whichever location ran the check. Sensitive response headers are masked by pattern: any name containing auth, api key, access/functions/subscription key, token, secret, password, credential, signature, cookie, session, csrf/xsrf or private key (for example `x-goog-api-key`, `apikey`, `x-functions-key`, `x-hub-signature-256`).
