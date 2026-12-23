---
"@checkstack/automation-common": minor
"@checkstack/automation-backend": minor
"@checkstack/automation-frontend": minor
---

A stored automation that can never run as written now tells you so, without opening the editor.

- An automation that refers to something that no longer exists (a field its trigger does not have, such as `p95LatencyMs` on a health-check number trigger, or a removed trigger or action) never fired and nothing said so. The automations list now shows "Needs attention" with the first reason, the automation's own page shows every reason, and the same text is a problem of the new kind "Automation needs attention" on the Problems page.
- The check uses the same validator the editor and every save use. It runs when the server starts (one server, safe to repeat) and after every save; reading the list never validates. The answer lives in the shared problem store, so every server gives the same one.
- Nothing is rewritten. `p95LatencyMs` has no successor to move to: `latencyMs` is the latency of one run and p95 is a statistic over a window, so a silent rewrite would change what the automation means. Fix it in the editor, for example with a condition on `health.system.p95_latency_ms`.

`Automation` gains an optional `needsAttention: { reasons: string[] }`; older servers leave it out and older browsers ignore it.
