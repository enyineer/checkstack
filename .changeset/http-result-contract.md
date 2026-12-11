---
"@checkstack/healthcheck-http-backend": minor
---

The HTTP request collector declares its result contract (assertable fields, default rules), with `statusCode lessThan 400` as the default rule. The response body is read with a 5 MiB memory cap: `bodyLength` is now the exact size in UTF-8 bytes (bytes past the cap are counted, not kept) and `bodyTruncated` flags a cut body. Response headers are captured as an ephemeral `headers` field, readable by rules with a JSONPath such as `$["content-type"]`. Transport failures now name their stage (DNS, connect, TLS, request or response).
