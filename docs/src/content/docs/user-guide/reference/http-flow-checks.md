---
title: "HTTP flow checks"
description: "Run several HTTP requests in order, pass values such as a token from one step to the next, and grade each step. Covers variables, cookies, redirects, credentials and masking."
---

An **HTTP flow** (`healthcheck-http.flow`) is a check item that sends several requests in order: log in, take the token from the answer, call an authorized endpoint. Each step has its own assertions, and a value one step extracts is available to the next. Everything an ordinary [HTTP health check](/checkstack/user-guide/reference/http-health-checks/) does applies to every step: the destination guard, the proxy, the trusted certificates and the client certificate.

## How a flow runs

Steps run top to bottom. For each step Checkstack:

1. waits `delayBeforeMs` if you set one,
2. substitutes variables into the URL, headers and body,
3. sends the request and follows redirects one hop at a time,
4. reads the values you asked it to `extract`,
5. grades the step's `assertions`.

A step that fails an unhealthy assertion, or whose extract finds nothing, stops the flow. The steps after it are `skipped` and the flow records `failedStep` and `failureClass`. That is a failed rule, not a transport error: a `401` at step 2 is a metric you assert on.

Only a request that cannot complete (DNS, connect, TLS, timeout, a blocked destination) or a configuration problem that prevents sending (a variable with no value, a line break in a header) fails the item as an error. The steps that ran before it keep their results.

## Configuration

| Field | What it does |
| --- | --- |
| `version` | Format version, always `1`. |
| `steps` | The steps, in order (1 to 25). |
| `timeout` | One time budget for the whole flow in milliseconds (1000 to 600000, default 60000). Delays, requests and redirect hops share it; each request gets at most `min(step timeout, time left)`. |
| `secretEnv` | Secrets the steps may use, for example `{ "API_PASSWORD": "${{ secrets.api_password }}" }`. |

Each step of type `request` has:

| Field | What it does |
| --- | --- |
| `id` | Stable slug (`a-z`, `0-9`, `_`, up to 32 characters). It keys history and variables, so keep it when you rename the step. |
| `name` | Readable name. |
| `method`, `url`, `headers`, `body` | The request. `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD` and `OPTIONS`. |
| `delayBeforeMs` | Wait before sending (0 to 60000). |
| `timeout` | Most time this request may take. |
| `extract` | Values to read from the response (below). |
| `assertions` | Checks on this step's response (below). |

## Variables

Write `${{ steps.<step id>.<variable> }}` in a later step's URL, a header value or the body. A step can only read variables of steps before it; saving a flow with a forward or unknown reference is refused. Write `${{ env.NAME }}` for a secret you mapped in `secretEnv`. Environment templates such as `{{ environment.baseUrl }}` work as in any HTTP item.

- In a **URL** the substituted value is URL-encoded, so an id with a space or `/` stays one path segment. Use variables for path and query parts, not for a whole URL.
- In a **header** or the **body** the value is inserted as is. A value that contains a line break is refused in a header.
- `${{ secrets.NAME }}` is not resolved inside a step. Map the secret in `secretEnv` and use `${{ env.NAME }}`.

### Extracting values

| `from` | `expression` | Reads |
| --- | --- | --- |
| `jsonPath` | `$.token` | A value in the JSON body. |
| `header` | `x-csrf-token` | A response header. |
| `regex` | `name="csrf" value="([^"]+)"` | The first capture group (or the whole match) in the body. Unsafe patterns are refused. |
| `cookie` | `session` | A cookie the server set, as the cookie jar holds it. |

A failed extract (nothing matched, or an empty value) stops the flow with `failureClass: extract`.

## Cookies and redirects

A cookie jar follows each run and applies [RFC 6265](https://www.rfc-editor.org/rfc/rfc6265) scoping: a cookie goes only to the host (and path, and secure transport) it was set for, and a `Domain` cookie to its subdomains. The jar lives for one run; nothing carries over between runs.

Redirects are followed hop by hop (up to 10). Every hop passes the destination guard, a `Set-Cookie` on an intermediate hop is kept, and `POST` becomes `GET` on `302` and `303` as in a browser.

## Credentials

- The check's own credentials (Basic or Bearer) are sent only to the origin of the flow's first step. A step on another origin, and a redirect to another origin, does not get them.
- An `Authorization` header you set on a step is dropped on a redirect to a different origin and kept on the same origin.

## Assertions

A step assertion uses the standard rule operators on one of these fields:

| `field` | Reads |
| --- | --- |
| `statusCode`, `responseTimeMs`, `bodyLength` | The step's numbers. |
| `ok` | `true` for a 2xx or 3xx answer. |
| `body` | The body text; with `jsonPath`, a value in the JSON body. |
| `headers` | Response headers, with a `jsonPath` such as `$["content-type"]`. |

A step with no assertions must answer 2xx or 3xx. Add any assertion (for example `statusCode equals 401` for a negative test) to replace that default.

The assertions are compiled into ordinary rules on flattened result fields, so the run explanation, problems and anomaly detection treat a flow like any other check. The flow reports:

| Field | Meaning |
| --- | --- |
| `steps.<id>.statusCode`, `.responseTimeMs`, `.ok`, `.skipped`, `.bodyLength` | Per-step metrics. |
| `success` | `true` when every step ran to completion. |
| `stepsPassed`, `stepsTotal` | Steps that passed all their assertions, and the step count. |
| `totalMs` | Duration of the whole flow. |
| `failedStep`, `failureClass`, `failureReason` | Which step stopped the flow and why (`assertion`, `extract`, `transport`, `timeout` or `config`). |

## Masking and the step trace

The run viewer shows a trace of every step: the request, the response, timings and extracted values. Header values whose name looks like a credential are masked, and so is any extracted value from a header or cookie, or whose variable name looks like a credential (`token`, `secret`, `key`, `session`, ...). Set `sensitive: true` or `false` on an extract to decide yourself. Sensitive extracted values are registered with the run's secret masker, so they are also removed from stored results, captures and messages. The trace is size-capped (bodies are cut) and the raw responses that assertions read are never stored.

## Import a cURL command

Paste a `curl` command to get a request step. The parser reads `-X`, `-H`, `-d` and the other `--data` options, `--data-urlencode`, `--json`, `-u`, `-b`, `-A`, `-e`, `-I`, `-G` and `--url`. Options that cannot be imported (`-k`, `-F`, certificates, proxies) are reported as warnings; set a proxy or certificate in the check's HTTP settings instead. The parser is `parseCurl` in `@checkstack/healthcheck-http-common`.

```ts
import { parseCurl } from "@checkstack/healthcheck-http-common";

const result = parseCurl({
  command: `curl -X POST https://api.example.com/login -H 'Content-Type: application/json' -d '{"user":"a"}'`,
});
if (result.ok) console.log(result.step.method, result.step.url, result.warnings);
```

## Example

A login followed by an authorized call, as a GitOps document:

```yaml
apiVersion: checkstack.io/v1
kind: Healthcheck
metadata:
  name: api-login-flow
spec:
  strategy: healthcheck-http.http
  intervalSeconds: 300
  config: {}
  collectors:
    - collectorId: healthcheck-http.flow
      config:
        version: 1
        timeout: 30000
        secretEnv:
          API_PASSWORD: "${{ secrets.api_password }}"
        steps:
          - type: request
            id: login
            name: Log in
            method: POST
            url: "{{ environment.baseUrl }}/login"
            headers:
              - name: Content-Type
                value: application/json
            body: '{"user":"monitor","password":"${{ env.API_PASSWORD }}"}'
            extract:
              - from: jsonPath
                expression: $.token
                variable: token
            assertions:
              - field: statusCode
                operator: equals
                value: 200
          - type: request
            id: me
            name: Who am I
            url: "{{ environment.baseUrl }}/me"
            headers:
              - name: Authorization
                value: "Bearer ${{ steps.login.token }}"
            assertions:
              - field: statusCode
                operator: equals
                value: 200
              - field: body
                jsonPath: $.name
                operator: equals
                value: monitor
```

## Test now

**Test now** runs the whole flow once without saving and shows the verdict and the trace. To test only the first steps, pass `upToStep` (`{ collectorEntryId, stepId }`) to the `testNow` procedure: the flow is cut after that step and the later steps are not sent.

> [!NOTE]
> Until a step editor ships, the **Steps** field shows the JSON editor in the check form. The stored shape is the same one the editor will use.
