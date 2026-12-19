---
"@checkstack/healthcheck-common": patch
"@checkstack/healthcheck-browser-common": minor
"@checkstack/healthcheck-browser-backend": patch
"@checkstack/healthcheck-browser-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/ui": patch
---

Found by running the browser check editor against the real `checkstack-browser` image.

- A run with per-step screenshots failed with "Output validation failed": a screenshot's result-section id carried its (up to 200 character) caption, past the 100 character id cap. The id is now short (`<item>:screenshots:<n>`) and the caption stays in the label.
- The browser image deleted every `test` folder in `node_modules`, including Playwright's own `lib/mcp/test`, so every browser run failed with "Cannot find module './mcp/test/browserBackend'". The strip now skips Playwright.
- An acting step's element box is measured before the action, so the step drawer now draws it on the page BEFORE the step (and shows the page after it) instead of on the page after.
- The editor shows why a test could not run next to the Test steps button, and exports the check's device as the recording's viewport (the device presets now live in `@checkstack/healthcheck-browser-common`, one table for the backend and the editor).
- The result viewer's number keys now select display entries (a screenshot strip is one tab).
