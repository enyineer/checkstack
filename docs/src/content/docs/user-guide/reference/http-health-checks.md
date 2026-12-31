---
title: "HTTP health checks"
description: "Request a URL and grade the status code, response time, headers and JSON body with rules. Covers config, body limits, header masking and Test now."
---

The HTTP health check plugin (`healthcheck-http`) requests a URL on a schedule and records what the server answered: the status code, the response time, the response headers and the body. Rules decide whether that answer is healthy. In the health check editor it is the **Website or API** type.

## What it checks

Each check item of the **HTTP request** kind (`healthcheck-http.request`) sends one request. A check can hold several items, for example a health endpoint and a login page, and every item is graded by its own rules.

The run separates two outcomes:

- **The request could not complete.** DNS failure, connection refused, a TLS handshake that fails, a timeout or a blocked destination. The run fails before any rule is checked, and the result viewer shows the stage it stopped at (DNS, Connect, TLS, Request, Response).
- **The server answered.** Any status code, including `404` or `503`, is a completed request. The status code, response time, headers and body become fields your rules grade. A new item starts with the default rule **Status code is less than 400**; change or remove it when a different answer is the healthy one.

## Configuration

Settings for the whole check (the strategy):

| Field | What it does |
| --- | --- |
| `timeout` | Overall execution timeout in milliseconds (100 to 600000, default 30000). |
| `authType` | `none` (default), `basic` (username and password) or `token` (sends `Authorization: Bearer <token>`). An item that sets its own `Authorization` header wins. |
| `authUsername`, `authPassword`, `authToken` | Credentials for the chosen `authType`. Password and token are secrets: stored encrypted and never shown again. |
| `proxyUrl`, `proxyUsername`, `proxyPassword` | Send requests through an HTTP proxy. The destination guard then applies to the proxy host. Supports `{{ environment.* }}` templates. |
| `clientCertificate`, `clientKey` | Client certificate and private key (PEM, both required together) presented to servers that demand mutual TLS (mTLS). Both are secrets. The certificate is sent on every HTTPS request of the check, including the steps of an [HTTP flow](/checkstack/user-guide/reference/http-flow-checks/). |
| `egressDenyCidrs` | Extra CIDR ranges the check may never connect to, on top of the always-on cloud metadata and link-local block. |
| `allowedHosts` | The only hosts the check may connect to, such as `api.example.com` or `*.example.com`. Covers the URL, the proxy, redirects and every step of an [HTTP flow](/checkstack/user-guide/reference/http-flow-checks/). Behind a proxy, a check with allowed hosts does not follow redirects. Required when a check with credentials has a [templated address](/checkstack/user-guide/concepts/environments/#keep-credentials-on-your-own-hosts). |

Settings of each **HTTP request** item:

| Field | What it does |
| --- | --- |
| `url` | Full URL. Supports templates such as `{{ environment.baseUrl }}/healthz`, so one check works for every environment of a system. The rendered URL is validated per run. |
| `method` | `GET` (default), `POST`, `PUT`, `DELETE` or `HEAD`. |
| `headers` | Request headers as name and value pairs (at most 100). Values support templates. |
| `body` | Request body as raw text, JSON, YAML, XML or form data. Supports templates. |
| `timeout` | Request timeout in milliseconds (100 to 600000, default 30000). |
| `emitTraceparent` | On by default. Sends a fresh W3C `traceparent` header and records its `traceId`, so a traced backend can link the probe to its spans. A `traceparent` header you set yourself is sent unchanged. |

Redirects are followed (up to 20 hops) and every hop passes the same destination guard as the first request; `Authorization` and `Cookie` are dropped on a hop to another origin. Behind a proxy, the proxy follows the redirects.

## Response body limits

Two limits apply to the body, for different purposes:

- **5 MiB read during the run.** The probe keeps at most the first 5 MiB (5,242,880 bytes) of the body in memory. Bytes past that are still read and counted, then dropped. Rules on `body` see those first 5 MiB. `bodyLength` is always the exact size of the whole body, and `bodyTruncated` is `true` when the body was cut. A JSON body longer than 5 MiB is cut mid-document, so a JSONPath rule on it fails with "body is not valid JSON".
- **Multi-step checks.** A step's `body` rules read the first 524,288 characters. When the body is longer, the step records `steps.<id>.bodyTruncated`, and a failed rule says that only the start was checked. The request itself still counts as answered, however large the body is.
- **64 KiB stored for the run viewer.** The raw response kept for the result viewer holds at most the first 64 KiB (65,536 bytes) of the body, cut on a character boundary, together with the real size. The viewer shows when a body was cut. The body is not part of the stored run result itself.

The raw response (body and headers) is stored only for failing runs (degraded or unhealthy) and for the latest healthy run of each check, system, environment and location. A failing run's capture is deleted together with its run.

> [!NOTE]
> Rules are evaluated during the run on the 5 MiB body, not on the 64 KiB capture. A rule can therefore pass or fail on content past the first 64 KiB that the run viewer does not show.

## Response headers

Response headers are recorded with lowercase names, so a rule reads them with a JSONPath on the `headers` field, for example `$["content-type"]`. Rules see the real values during the run.

When the raw response is stored for the run viewer (and in a **Test now** result), sensitive header values are replaced with `••••••` and the header is listed as masked. A header is masked when its name, ignoring case and the characters `-`, `_` and `.`, contains any of: `auth` (covers `authorization`, `proxy-authorization`, `x-auth-token`), `apikey` (`x-api-key`, `apikey`, `x-goog-api-key`), `accesskey`, `functionskey` (`x-functions-key`), `subscriptionkey` (`ocp-apim-subscription-key`), `token`, `secret`, `password`, `passwd`, `credential`, `signature` (`x-hub-signature-256`), `cookie` (`cookie`, `set-cookie`), `session`, `csrf`, `xsrf` or `privatekey`. Any secret value of the check (a password, a token, a secret environment variable) that the server echoes back in the body or a header is masked as well, whether the check ran on the core or on a satellite. Headers are never part of the stored run result.

## Assertable fields

| Field | Kind | Notes |
| --- | --- | --- |
| `statusCode` | number | The HTTP status code. Default rule: less than 400. |
| `statusText` | text | The reason phrase, for example `Not Found`. |
| `responseTimeMs` | duration (ms) | Time from the start of the request to the end of the body. |
| `body` | JSON | The body text. Use a JSONPath (`$.status`) to read a JSON value, or a text operator (`contains`, `matches`) on the whole body. |
| `bodyLength` | bytes | Exact body size in bytes. |
| `bodyTruncated` | boolean | Present and `true` only when the body passed the 5 MiB read limit. |
| `bodySha256` | text | SHA-256 (lowercase hex) of the whole body, past the 5 MiB read limit included. Pin it with an **is** rule to be told when a page or file changes. |
| `headers` | JSON | Response headers by lowercase name, read with `$["header-name"]`. |
| `success` | boolean | `true` for a 2xx or 3xx status. |
| `traceId` | text | The trace id of the emitted `traceparent`, when one was sent. |

`body` and `headers` are not stored on the run, so they are not charted. The other fields are, and `responseTimeMs` and the success rate feed anomaly detection.

## Check that a body does not contain text

Use the `body` field with the **does not contain** operator (`notContains`) to fail a check when an error string shows up, for example `Exception` or `maintenance`. The rule needs no extra field: it reads the same body the other text rules read. To fail on a pattern use **does not match pattern** (`notMatches`).

## Detect content changes

`bodySha256` is the hash of the whole body. Run the check once, copy the hash from the result, and add the rule **Body SHA-256 is** `<hash>`. The rule fails as soon as the content changes, which works for downloads, a published policy page or a pinned script.

## Example rule set

In the editor, open the check item's **Rules** and add one rule per line, or run **Test now** and click a value in the response to turn it into a rule. The set below says: the endpoint answers 200 with JSON, reports `status: ok`, every dependency is up, and it is degraded (not down) when it answers slower than 800 ms.

The same check as a GitOps document:

```yaml
apiVersion: checkstack.dev/v1
kind: Healthcheck
metadata:
  name: payments-api-health
spec:
  strategy: healthcheck-http.http
  intervalSeconds: 60
  config:
    authType: token
    authToken: "${{ secrets.payments-api-token }}"
    # Required: the check has a secret and the environment decides its address.
    allowedHosts: ["*.example.com"]
  collectors:
    - collectorId: healthcheck-http.request
      config:
        url: "{{ environment.baseUrl }}/healthz"
        method: GET
        timeout: 10000
      assertions:
        - field: statusCode
          operator: equals
          value: 200
        - field: headers
          jsonPath: '$["content-type"]'
          operator: startsWith
          value: application/json
        - field: body
          jsonPath: $.status
          operator: equals
          value: ok
        - kind: group
          id: dependencies
          label: Dependencies are up
          mode: all
          rules:
            - field: body
              jsonPath: "$.checks[*].status"
              operator: equals
              value: up
              match: every
        - field: responseTimeMs
          operator: lessThan
          value: 800
          severity: degraded
```

A rule without `severity` makes the run unhealthy when it fails; `severity: degraded` marks it degraded instead. Mark a rule `optional: true` when the field may be missing from some responses: it is then skipped instead of failing. See [GitOps kinds](/checkstack/user-guide/reference/gitops-kinds/) for the rest of the `Healthcheck` document.

## Test now

**Test now** in the health check editor runs the draft once, without saving, against the system and environment you pick and from the location you pick (the core or an online satellite). It goes through the same destination guard, body limits and header masking as a real run, and shows the result in the result viewer: the verdict, the stage a failed request stopped at, the timing waterfall, the headers and the body. Nothing is stored. Click a value in the body or the headers to add a rule for it.

For the editor workflow and the limits on how often you can test, see [Health checks](/checkstack/user-guide/concepts/health-checks/).
