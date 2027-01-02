# @checkstack/healthcheck-http-common

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: @checkstack/healthcheck-http-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - No longer exported, because no plugin used them: `FLOW_SUCCESS_FIELD`, `FlowIssue`, `HEADER_NAME_PATTERN`, `locateStepAssertion`, `tokenizeShell`, `validateFlowSteps`.

  Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

### Minor Changes

- fe5dedc: New **HTTP flow** check item (`healthcheck-http.flow`): several HTTP requests in order, with values extracted from one response (JSONPath, header, regex or cookie) and substituted into later steps as `${{ steps.<id>.<variable> }}`, per-step assertions with the standard operators, a per-run RFC 6265 cookie jar and one time budget for the whole flow.

  - Every step and every redirect hop goes through the strategy's guarded transport (destination deny ranges, proxy, trusted certificates, client certificate). Substituted URL values are URL-encoded, a line break in a header value is refused, the check's own credentials go only to the flow's first origin, and `Authorization` is dropped on a cross-origin redirect.
  - A 401 at a step, a failed extract and an assertion failure are metrics and failed rules (`steps.<id>.statusCode`, `.responseTimeMs`, `.ok`, `.skipped`, `stepsPassed`, `stepsTotal`, `totalMs`, `failedStep`, `failureClass`), never a collector error; later steps are `skipped`. Only a request that cannot complete, or a configuration problem, sets `error`, keeping earlier steps' results.
  - Extracted header and cookie values, and values named like a credential, are masked in the per-step trace and registered with the run's secret masker.
  - The steps field declares the editor kind `httpSteps` (`httpStepsKind`), so a step editor can be contributed later; until then the form shows the JSON editor.
  - `@checkstack/healthcheck-http-common` (new) holds the step schemas, the assertion compiler, variable-reference helpers and `parseCurl`, which turns a pasted `curl` command into a request step.
  - HTTP request additions: a `bodySha256` metric for content change detection, mutual TLS (`clientCertificate` and `clientKey` on the HTTP strategy), and the `PATCH` and `OPTIONS` methods in the transport. A "body must not contain" check is the existing `notContains` rule on `body`.

- fe5dedc: New step editor for HTTP flow checks, replacing the JSON text editor of the `steps` field. Steps are cards (`POST /login`, name, last test result) with a panel (a bottom sheet on a phone) holding Request, Extract and Assertions tabs. Paste a cURL command as a step or into a URL field, complete `${{ steps.<id>.<name> }}` and `${{ env.NAME }}` as you type, pick a stored secret with "Insert secret" (the editor keeps the flow's secret mapping in step, which is now hidden in the form), see the variables of earlier steps, test the flow, open a step's masked request and response from its badge, and "Run up to this step". Step ids are made from the step names and renaming updates the references of later steps. A step assertion may now carry `id`, `match`, `index` and `optional`, which the compiled rules honor.

  Problems across steps (a reference to a later step, duplicate ids, an unmapped secret) now block Save. `{{` in a step field also offers the check's own values (`check.*`, `system.*`, `environment.*`), "Insert secret" writes at the caret or over the selection, and the secret picker can create a new secret (name and value) through the secrets settings when the caller may create secrets.

- fe5dedc: A failed run says what failed, where and why in plain words, also when an older release stored it. A run that could not connect names the address and the cause ("Could not connect to orders-db:5432: connection refused"), and a multi-step request names the step and the field ("Check out: status code 500, expected 200") instead of `steps.check_out.statusCode`.

  New: a collector can put result fields that depend on its settings in words (`describeResult`), and a strategy can say where it connects to (`describeTarget`, answered by `HealthCheckStrategyBase` for the usual field names). `getDetailedHistory` takes `latestFailureOf`: the newest run that did not pass of each listed check, in one read.

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Stored secrets of a health check stay where they were entered for. Someone who manages a check through a team, without the right to use secrets, now has to enter a secret again, or ask someone who may use secrets, before they save or test a check that:

  - opens another address in a step of an HTTP flow while the check keeps a token or password (as was already the case for the address of a plain request);
  - uses a stored secret in another field, another check item or another type of check;
  - has a changed script, request or browser step that can read a secret from the check item's **Secrets**.

  For plugins, `x-step-destination` marks an address that receives the check's credentials and that the collector fills in while it runs, such as the URL of a step. Use `x-destination` for every other address.

- fe5dedc: An HTTP check no longer fails when a server answers with a very large body: status, timing and headers are still recorded, and a multi-step check says when a body rule was checked on the start of the body only.
- fe5dedc: The package has a README and a description on npm, and says whether plugin authors compile against it. CI reports a changed signature of every such package.
- fe5dedc: Follow the id rules and the shared state helpers of the plugin runtime. No change in behavior.
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
  - @checkstack/common@1.0.0
