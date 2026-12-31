---
"@checkstack/healthcheck-http-backend": minor
"@checkstack/healthcheck-http-common": minor
---

New **HTTP flow** check item (`healthcheck-http.flow`): several HTTP requests in order, with values extracted from one response (JSONPath, header, regex or cookie) and substituted into later steps as `${{ steps.<id>.<variable> }}`, per-step assertions with the standard operators, a per-run RFC 6265 cookie jar and one time budget for the whole flow.

- Every step and every redirect hop goes through the strategy's guarded transport (destination deny ranges, proxy, trusted certificates, client certificate). Substituted URL values are URL-encoded, a line break in a header value is refused, the check's own credentials go only to the flow's first origin, and `Authorization` is dropped on a cross-origin redirect.
- A 401 at a step, a failed extract and an assertion failure are metrics and failed rules (`steps.<id>.statusCode`, `.responseTimeMs`, `.ok`, `.skipped`, `stepsPassed`, `stepsTotal`, `totalMs`, `failedStep`, `failureClass`), never a collector error; later steps are `skipped`. Only a request that cannot complete, or a configuration problem, sets `error`, keeping earlier steps' results.
- Extracted header and cookie values, and values named like a credential, are masked in the per-step trace and registered with the run's secret masker.
- The steps field declares the editor kind `httpSteps` (`httpStepsKind`), so a step editor can be contributed later; until then the form shows the JSON editor.
- `@checkstack/healthcheck-http-common` (new) holds the step schemas, the assertion compiler, variable-reference helpers and `parseCurl`, which turns a pasted `curl` command into a request step.
- HTTP request additions: a `bodySha256` metric for content change detection, mutual TLS (`clientCertificate` and `clientKey` on the HTTP strategy), and the `PATCH` and `OPTIONS` methods in the transport. A "body must not contain" check is the existing `notContains` rule on `body`.
