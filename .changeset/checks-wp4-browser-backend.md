---
"@checkstack/healthcheck-browser-backend": minor
---

New browser check: a `browser` strategy and a `flow` collector run the steps of `@checkstack/healthcheck-browser-common` in Chromium with Playwright. The browser runs inside the script sandbox (own network namespace with the check's blocked ranges filtered by the kernel, so redirects and WebSockets cannot reach them; Chromium's own sandbox stays on). Reports passed, failedStep, failureClass, retriesUsed, locatorFallbacksUsed, consoleErrors, failedRequests, LCP, CLS and TTFB, per-step screenshots with element boxes and suggested locators, secret masking, a per-node concurrency limit, retry once before failing, and Test now `upToStep` + `snapshot` for the element picker. A node without a browser reports why.
