---
"@checkstack/telemetry-common": major
"@checkstack/telemetry-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/ai-backend": patch
---

Signals explorer: every tab now shows its count as soon as the page loads, not only after you open it. Each count is already one cheap backend COUNT (`count*AcrossStreams`), so the page runs them all at once instead of waiting for the open tab's count first, and low-power devices no longer skip the other tabs.

The docs index is regenerated for the updated Signals explorer page.

BREAKING CHANGES:
- `SignalsTabCountArgs` no longer has `enabled`: a tab's `useTabCount` hook now always runs on page load, so keep it a single COUNT read and drop any `enabled` handling.
- `tabsToCount` is removed from `@checkstack/telemetry-common`; there is no replacement, every visible tab is counted.
