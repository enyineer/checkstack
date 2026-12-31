---
"@checkstack/common": major
"@checkstack/frontend": patch
"@checkstack/dashboards-frontend": patch
---

A custom time range reads as words ("30 days ago to 20 days ago", or two dates) in the top bar and on dashboards instead of "now-30d → now-20d". On a phone the button says "Custom".

BREAKING CHANGES:

- `describeTimeRange` needs `formatInstant`, which writes a fixed date. Pass `formatDateTime` from `@checkstack/ui` in a frontend.
