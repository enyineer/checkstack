---
"@checkstack/common": minor
"@checkstack/secrets-common": minor
"@checkstack/healthcheck-common": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-http-common": patch
---

Stored secrets of a health check stay where they were entered for. Someone who manages a check through a team, without the right to use secrets, now has to enter a secret again, or ask someone who may use secrets, before they save or test a check that:

- opens another address in a step of an HTTP flow while the check keeps a token or password (as was already the case for the address of a plain request);
- uses a stored secret in another field, another check item or another type of check;
- has a changed script, request or browser step that can read a secret from the check item's **Secrets**.

For plugins, `x-step-destination` marks an address that receives the check's credentials and that the collector fills in while it runs, such as the URL of a step. Use `x-destination` for every other address.
