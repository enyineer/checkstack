---
"@checkstack/healthcheck-backend": minor
---

`healthcheck.propose` now accepts optional `stateThresholds` and `notificationPolicy` next to `assignToSystemId`, so an agent can create a health check, assign it to a system and give the assignment custom thresholds in ONE approval instead of a follow-up `healthcheck.associateSystem` call per check. Both use the same schemas as `associateSystem`. The dry run validates them together with the configuration and reports every issue at once with a path and a fix: options without `assignToSystemId`, malformed shapes, and unreachable thresholds (degraded above unhealthy, or a window failure count above `windowSize`) are rejected. The confirm card and summary show the thresholds and policy. The health-check AI guidance mentions the new fields.
