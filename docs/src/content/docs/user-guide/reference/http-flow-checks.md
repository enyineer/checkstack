---
title: "Multi-step HTTP checks"
description: Run several HTTP requests in order, pass values such as a token from one step to the next, and grade each step.
---

A **multi-step HTTP request** (`healthcheck-http.flow`), a flow for short, is a check item that sends several requests in order: sign in, take the token from the answer, call an authorized endpoint. Each step has its own assertions, and a value one step extracts is available to the next. Everything an ordinary [HTTP health check](/checkstack/user-guide/reference/http-health-checks/) does applies to every step: the destination guard, the proxy, the trusted certificates and the client certificate.

## How a flow runs

Steps run top to bottom. For each step Checkstack:

1. waits `delayBeforeMs` if you set one,
2. substitutes variables into the URL, headers and body,
3. sends the request and follows redirects one hop at a time,
4. reads the values you asked it to `extract`,
5. grades the step's `assertions`.

A step that fails an unhealthy assertion, or whose extract finds nothing, stops the flow. The steps after it are `skipped` and the flow records `failedStep` and `failureClass`. That is a failed rule, not a transport error: a `401` at step 2 is a metric you assert on.

Only a request that cannot complete (DNS, connect, TLS, timeout, a blocked destination) or a configuration problem that prevents sending (a variable with no value, a line break in a header) fails the item as an error. The steps that ran before it keep their results.

## Build a flow in the editor

For a new check, choose **Multi-step HTTP request** as its type. For an existing HTTP check, select **Add another check item**, then **Multi-step HTTP request**. The **Steps** field is a step editor, not a text box: you never write the JSON by hand.

1. Select **Add the first step**, then **Blank request** (or **Paste cURL**). Each step appears as a card such as `POST /login` with its name, its position and, after a test, its result.
2. The step opens in a panel beside the list (a bottom sheet on a phone). Use the tabs:
   - **Request**: name, method, URL, headers, body and the wait before sending. Type `${{` in a URL or header value to complete a value from an earlier step or a secret, or `{{` to also see the check's own values (`check.*`, `system.*`, `environment.*`). The body is None, JSON (checked as you type, with **Format**) or Text; **Insert variable** writes a reference at the caret.
   - **Extract**: pick where a value comes from (JSON body, response header, body regex or cookie), the expression and the variable name. **Mask the value** is on for headers, cookies and names such as `token`; switch it off for a value you want to see in traces.
   - **Assertions**: the same rule rows as the check's own rules, on this step's response. With no rule, the step must answer 2xx or 3xx.
3. Select **Add step** for the next one. Variables appear under the list, and only steps after the one that extracts them can use them.

To import a request, choose **Paste cURL** in the step picker, or paste a `curl ...` command straight into a step's URL field. Options that cannot be imported (`-k`, `-F`, certificates, proxies) are listed under the field.

### Secrets

Use the key button next to a URL or header value (or **Insert variable** in the body) to pick a stored secret. It is written at the caret, or over the selected text. The list ends with **New secret...** (only if you may create secrets): enter a name and a value and the secret is created through the secrets settings, then inserted. If you may create secrets only through a team grant, pick the team that owns the new secret. The editor writes `${{ env.NAME }}` for you and keeps the flow's secret mapping in step: it adds the secret when you pick it and removes it when no step uses it anymore. You never edit that mapping by hand. **Advanced** lists the secrets the flow can read (read only, never the values).

A header such as `Authorization` with a plain-text value gets a hint to use a secret instead.

### Step ids

Every step has an id that keys its history and its variables. It is made from the name (`Log in` becomes `log_in`) and follows the name until you change it yourself under **Request**, **Advanced**. Changing an id updates the `${{ steps.<id>.<name> }}` references of the steps after it. Ids use `a-z`, `0-9` and `_` and must be unique, so failure messages read like `Step "log_in" ...`.

### Test the flow

- **Test flow** runs every step once without saving. Each card shows the status, the time and how many values it extracted.
- Select a card's badge to see the masked request, the response, the redirects and the extracted values of that step.
- **Run up to this step** (on the card's menu and in the panel) cuts the flow after that step; later steps show **Not run**.
- After you change the flow, the results stay visible but are marked out of date.
- Problems land on the card and the tab they belong to, and the panel opens on the first tab with a problem. Problems across steps (a reference to a step that runs later, a duplicate id, a secret nothing maps) block Save until you fix them.

> [!NOTE]
> Moving steps works with the arrow buttons on every screen size, and with the keyboard on the drag handle (Space, arrow keys, Space).

## Configuration

| Field | What it does |
| --- | --- |
| `version` | Format version, always `1`. |
| `steps` | The steps, in order (1 to 25). |
| `timeout` | One time budget for the whole flow in milliseconds (1000 to 600000, default 60000). Delays, requests and redirect hops share it; each request gets at most `min(step timeout, time left)`. |
| `secretEnv` | Secrets the steps may use, for example `{ "API_PASSWORD": "${{ secrets.api_password }}" }`. The step editor maintains it for you and hides it in the form. |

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

An assertion can also carry `match` (`every`, `any`, `none`, `index` with `index`) and `optional: true` for JSONPaths that return several values, and an `id` the editor keeps while you edit. A step with no assertions must answer 2xx or 3xx. Add any assertion (for example `statusCode equals 401` for a negative test) to replace that default.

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
apiVersion: checkstack.dev/v1
kind: Healthcheck
metadata:
  name: api-login-flow
spec:
  strategy: healthcheck-http.http
  intervalSeconds: 300
  config:
    # Required: the check has a secret and the environment decides its address.
    allowedHosts: ["*.example.com"]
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
> Where the step editor is not available (a front end without it), the **Steps** field shows a JSON/YAML editor with the same stored shape. GitOps, the API and the AI assistant always use that plain JSON.
