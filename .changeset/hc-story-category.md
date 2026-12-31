---
"@checkstack/healthcheck-backend-api": major
"@checkstack/healthcheck-common": major
"@checkstack/healthcheck-backend": major
---

A health-check strategy's `category` is now required and is one of the platform's well-known `StrategyCategory` ids; the platform owns each category's label and order.

BREAKING CHANGES:
- `HealthCheckStrategy.category` is required. `categoryLabel` and custom (non-`StrategyCategory`) categories are removed; `categoryLabel(...)` derivation is gone and `describeStrategyCategory` takes a `StrategyCategory`.
- `collectorItemLabels` no longer falls back to a raw collector id: an unknown item reads "Unknown check item". Explained rules carry `field`, `fieldLabel`, `symptom`, `actual`, `expected` and `failing`.
- New `getDefinitionNames` procedure (display names of collectors, check types and result fields), and shared story link helpers (`HEALTH_STORY_LINK_NAMESPACE`, `healthRunLinkId`, `parseHealthRunLinkId`).
