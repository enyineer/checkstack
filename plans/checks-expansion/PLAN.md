# Check types expansion (draft for critique)

Scope decided by user: Tier 1 + extensions, in PR #567, built by Sonnet agents.
User emphasis: multi-step HTTP and browser checks must be EASY to configure and
may need a new kind of configuration editor. Browser authoring with only text
inputs is finicky.

## Facts about today's platform
- 16 check types; each is a plugin `plugins/healthcheck-<x>-backend` with a
  strategy (transport client) + collectors (result schema + assertions).
- Editor: health-check editor page (editor kit: sections, index, sticky save,
  TestPanel "Test now"). Collector config renders through the shared
  schema-driven DynamicForm (`core/ui/src/components/DynamicForm`), with
  `x-editor-types` for template-capable fields.
- Frontend extension: `ResultViewerSlot` lets a plugin render a custom RESULT
  view. There is NO slot for a custom CONFIG editor.
- All checks are outbound (pull). Raw inbound HTTP is possible via
  `rpc.registerHttpHandler({ handler, path })`.
- Satellites run checks remotely (Dockerfile.satellite, non-root supervisor).
- Collector rule: only transport failures set `error`; everything else is an
  assertable metric (see .claude/rules/healthcheck-collectors.md).
- License: Elastic-2.0; no GPL/AGPL. Playwright is Apache-2.0.

## Platform pieces (built first)
1. `CollectorConfigEditorSlot` (healthcheck-common): a plugin can replace the
   DynamicForm for one collector with its own editor component. Contract:
   `{ value, onChange, errors, secrets/templates context, testRun(partial) }`.
   The saved config stays plain JSON validated by the collector's zod schema,
   so GitOps/YAML, AI tools and the API keep working unchanged.
2. Shared `StepListEditor` in @checkstack/ui (with Storybook): ordered step
   cards (add, duplicate, drag/keyboard reorder, collapse, per-step status
   badge from the last test run), a step-type picker, and a side "variables"
   panel listing values extracted by earlier steps. Works on mobile (stacked
   cards, reorder via up/down buttons).
3. Per-step test results: "Test now" returns a per-step trace (request,
   response, extracted variables, timings, screenshot for browser) shown
   inline under each step card.

## Multi-step HTTP ("HTTP flow" collector in healthcheck-http-backend)
- Steps: request (method, URL, headers, body; auth reuse from strategy),
  extract (JSONPath / header / regex / cookie -> named variable), assert
  (inline, per step, same operators), wait.
- Variables: `{{steps.login.token}}` usable in later steps; secrets via the
  existing secret templating; cookies carried automatically (cookie jar).
- Result: per-step statusCode/timings + flow totals (stepsPassed, totalMs,
  failedStep). Transport failure only if a request cannot complete; a 401 at
  step 2 is a metric + failed assertion, not a transport error.
- Import: paste a cURL command -> request step; import a HAR/Postman
  collection -> steps (stretch).

## Browser checks (new plugin healthcheck-browser-backend)
Runtime: Playwright + Chromium, NOT in the main image by default; installed
on request (library/installer pattern like speech engines) or a separate
`-browser` image variant for app and satellites. Runs isolated per run
(fresh context), with timeouts, screenshot on failure, HAR/trace capture,
console errors, Web Vitals (LCP, CLS, TTFB), resource failures.

Authoring (the hard part) - proposed layered approach:
A. Step editor with structured steps (goto, click, fill, select, press, wait
   for, assert text/visible/url/title, screenshot, extract). Each step
   targets an element via a "locator" built from role + accessible name
   (Playwright getByRole/getByLabel/getByText) rather than raw CSS; raw CSS/
   XPath allowed as an advanced fallback.
B. Element picker: "Pick element" opens a live remote browser session
   rendered in the editor (CDP screencast streamed over WebSocket from the
   pod/satellite that will run the check). Clicking in the screencast
   resolves the element server-side and proposes the most robust locator
   (role+name > label > test-id > text > CSS), with a live "matches N
   elements" indicator.
C. Recorder: "Record" in the same live session turns clicks/typing into
   steps automatically (like Playwright codegen), then the user edits them.
D. Import: Chrome DevTools Recorder JSON export (users record in their own
   Chrome) and Playwright test scripts (subset) -> steps.
E. Step-by-step replay in "Test now": shows a screenshot per step, the
   failing step highlighted with the element outline.

Secrets: fill steps can use secret templates; values masked in traces and
screenshots of password fields blurred.

## Push checks (new: healthcheck-push / "heartbeat")
- Each push check gets a unique URL with a token (`/api/healthcheck/push/
  <token>`), via registerHttpHandler; GET/POST, optional `?status=fail&msg=`,
  optional run duration (`/start` + finish pings, like cron monitors).
- Schedule: expected every N minutes, or a cron expression, plus a grace
  period. Missed window -> unhealthy run synthesized by a scheduler job.
- Payload fields (exit code, duration, message) become assertable metrics.
- Scale: token lookup via DB index; missed-window detection via the queue,
  idempotent across pods.

## New protocol plugins
SMTP/IMAP/POP3 (STARTTLS, auth, banner, optional send-and-receive round trip),
LDAP (bind, search, result count), MQTT (connect, publish/subscribe round
trip, retained topic value), Kafka (broker reachable, topic exists, consumer
group lag), RabbitMQ (queue depth, consumers via management API or AMQP),
MongoDB (ping, query/count), Elasticsearch/OpenSearch (cluster health,
shards), WebSocket (connect, send, expect message), FTP/SFTP (login, list,
file exists/age). Each with real-protocol IT tests in the existing
docker-compose integration lane.

## Extensions
- DNS: SOA, SRV, CAA, PTR; DNSSEC validation; consistency across all
  authoritative nameservers.
- TLS: OCSP/revocation, min TLS version, weak ciphers, hostname match metric.
- SNMP: multiple OIDs/walk; presets for interface traffic/errors.
- HTTP: mTLS client cert, keyword-absent, content hash/change detection.
- Kubernetes: deployment ready replicas, pod restarts, CronJob last success
  (in-cluster service account or kubeconfig secret).
- Ping: IPv6; traceroute hop count.
- Domain expiry: RDAP days remaining (new small plugin).

## Work order
1. Platform pieces (slot, StepListEditor, per-step test trace).
2. HTTP flow (validates the step editor on the simpler case).
3. Push checks.
4. Browser checks (runtime, then authoring layers A, E, D, then B/C).
5. Protocol plugins + extensions in parallel batches, each with IT tests.
6. Docs pages, changesets, screenshots.

## Open questions for critics
- Is a live remote browser (B/C) worth it vs. import + structured steps?
  Security of streaming a server-side browser to the UI?
- Should browser checks run only on satellites by default?
- Is the CollectorConfigEditorSlot the right extension shape?
- What's missing or over-scoped for 1.0?

---
# Revision after critique (UX critic + architecture/security critic)

## Accepted
- Reuse, don't reinvent: extract automation-frontend's step list (dnd-kit
  list, AddItemDialog picker, ItemPanel, StepTestPanel, template completion)
  into @checkstack/ui and move automation onto it in the same PR. Add
  KeyboardSensor + Move up/down buttons + aria-live announcements.
- Editor extension: field-level. Collectors declare `editorKind` on step-list
  fields (`httpSteps`, `browserSteps`) rendered via the existing
  FieldRendererSlot; everything else stays DynamicForm. Fallback = JSON/YAML
  view when the frontend is absent. zod issues with paths map to step cards.
  Config gets a `version` field. Steps = discriminated union on `type`.
- Variable syntax: the existing `${{ steps.<id>.<var> }}`; step ids are
  user-set stable slugs (they key history/charts).
- HTTP flow: one step type (request) with tabs Request / Extract / Assertions;
  "delay before" property. cURL paste on Add step and in the URL field.
  Per-step assertions compile to standard collector assertions on flattened
  fields (`steps.<id>.statusCode`). SSRF guard on every step and redirect via
  the strategy's guarded fetch; URL-encode substitutions, reject CR/LF in
  headers; cookie jar with RFC 6265 scoping; strip Authorization cross-origin;
  extracted values registered with the secret masker (header/cookie extracts
  sensitive by default); one timeout budget; failed extract => later steps
  `skipped`, `failedStep` set, not `error`.
- Per-step results: card badge (status, ms, vars) opens the TestPanel drawer
  at that step; variables panel shows last-run values (masked); "Run up to
  this step".
- Browser authoring for 1.0 = A + D + E + snapshot picker:
  A structured steps with engine-neutral locators `{ role, name, exact,
  label, text, testId, css? }`, human sentence per step;
  D Chrome DevTools Recorder JSON import as the headline on-ramp (keep all
  selector candidates as an ordered fallback chain);
  E replay: per-step screenshot with matched element outlined, match count,
  failure class, "Use suggested locator";
  Snapshot picker: "Test up to step N" returns screenshot + element boxes +
  ariaSnapshot; user clicks the screenshot; client builds the locator. Uses
  test-now proc/authz, works through the satellite bridge, no live session.
  Live CDP picker/recorder deferred past 1.0.
- Flakiness: auto-wait + web-first assertions; sleep only under Advanced;
  per-step timeout/retry; check-level "retry once before unhealthy";
  metrics retriesUsed, locatorFallbacksUsed, failedStep, failureClass.
- Browser runtime: Chromium sandbox stays on (refuse, never --no-sandbox
  silently); egress through the kernel-level script sandbox netns (bwrap +
  slirp4netns + nftables deny ranges) or a denylist-enforcing local proxy;
  QUIC off, WebRTC non-proxied UDP off; only http(s), no downloads; pipe
  transport; process-group kill; per-pod concurrency semaphore; mask every
  secret-filled element in screenshots; no Playwright traces; HAR off;
  screenshots size-capped under retention. Viewport/device/locale presets,
  third-party domain blocklist. License guard extended to the browser image.
  Spike Playwright on Bun first.
- Push checks ("Push" type, not "heartbeat"): token per assignment (+env),
  128-bit, SHA-256 hash stored, shown once, rotatable, also Bearer header,
  path redacted in logs; short stable path independent of plugin id
  (`/push/<token>`); maxBodyBytes ~64 KB, rate limits, ping coalescing,
  uniform 404, not on status-page domains. Strategy capability
  `execution: "pull" | "push"` (no satellites for push). One repeatable
  sweeper job; `next_deadline`/`missed_for` claimed atomically with DB now();
  run stamped at deadline; cron timezone stored; honours pause/maintenance.
  Test now shows last ping + copyable curl.
- Protocol libs: ldapts, mqtt, imapflow, basic-ftp (MIT); STARTTLS via
  tls.connect({socket}) gets an IT test. TLS: no weak-cipher scan (BoringSSL
  would falsely pass); OCSP only if Bun supports it, verified by test. DNS:
  expose the AD flag rather than full DNSSEC validation. WebSocket: note the
  DNS-pin gap. Kubernetes: kubeconfig secret by default; in-cluster
  credentials only behind an operator opt-in setting.

## Needs user decision
1. Scope: critics advise deferring Kafka, MongoDB, Elasticsearch/OpenSearch
   and RabbitMQ (as plugins), FTP, Kubernetes, traceroute to 1.x.
2. Browser runtime packaging: separate `-browser` image variant vs a
   browser-worker sidecar (install-on-request on Alpine cannot work).

## User decisions (2026-12-19)
1. Scope: critics' cut + Kubernetes (users asked for it). 1.0 = step editor,
   HTTP flow, Push, browser checks, SMTP/IMAP/POP3, LDAP, MQTT, WebSocket,
   Elasticsearch/OpenSearch + RabbitMQ as HTTP templates, Kubernetes
   (kubeconfig secret default; in-cluster only via operator opt-in), DNS/TLS/
   HTTP/SNMP/Ping-IPv6/domain-expiry extensions. 1.x: Kafka, MongoDB,
   FTP/SFTP, traceroute.
2. Browser runtime: separate `checkstack-browser` and
   `checkstack-satellite-browser` image variants.
3. No live browser view at all. Browser checks are created from Chrome
   DevTools Recorder JSON (paste/drop; NO Chrome extension for now) or built
   by hand in the step editor. Snapshot picker (click an element on a step's
   test screenshot) is included.
4. Import cleanup: merge key presses into fill, drop scroll/hover noise,
   waits -> auto-wait, readable sentence per step, password/token-like typed
   values must be bound to a secret before save, suggested final-page
   assertions (URL, title, visible text). All recorded selectors kept as an
   ordered fallback chain; fallback use = warning metric. "Export to Chrome
   Recorder JSON" round-trips a check back to Chrome.
5. Playwright syntax: a "Check" step accepts an easy Playwright expect line,
   e.g. `expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()`
   or `expect(page).toHaveURL(/dashboard/)`. It is PARSED (never eval'd) into
   the structured step and the form and text view stay in sync both ways.
   Supported subset: page.getByRole/getByLabel/getByText/getByTestId/
   getByPlaceholder/locator(css), .first()/.nth(n)/.filter({hasText}),
   matchers toBeVisible/toBeHidden/toHaveText/toContainText/toHaveValue/
   toHaveCount/toBeEnabled/toBeDisabled/toBeChecked, page matchers
   toHaveURL/toHaveTitle, `.not.`. Unknown syntax -> inline error with column.
6. Script step: a JS step with Playwright `page` and `expect` for logic the
   structured steps can't express. Runs inside the same sandboxed browser
   worker (no host access, egress-restricted netns), time-limited, its
   console output captured; returned values can feed `${{ steps.<id>.x }}`.
