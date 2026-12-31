---
"@checkstack/healthcheck-frontend": minor
---

Health-check display names: the `collector`, `healthCheckStrategy` and `resultField` namespaces, plus the `healthcheck` problem-story link resolver (check and run). Collectors and check types are never shown by raw id any more: the problem evidence, chart groups, run viewer, list and editor use names, and an uninstalled item reads "Unknown check item". A guard test fails on new raw-id labels.
