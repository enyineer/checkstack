---
"@checkstack/common": minor
"@checkstack/notification-backend": patch
"@checkstack/api-docs-common": patch
"@checkstack/api-docs-backend": patch
"@checkstack/api-docs-frontend": patch
"@checkstack/ui": patch
"@checkstack/backend": patch
"@checkstack/frontend": patch
"@checkstack/auth-backend": patch
"@checkstack/auth-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/secrets-backend-vault": patch
"@checkstack/dashboards-backend": patch
"@checkstack/ai-backend": patch
"@checkstack/healthcheck-container-backend": patch
---

Fix slow regular expressions on user- and config-supplied input (CodeQL js/polynomial-redos). `@checkstack/common` exports `trimTrailingSlashes`, a linear replacement for `value.replace(/\/+$/, "")`, now used everywhere that pattern was. `stripUnsafeMarkdownLinks` in notification-backend parses links with a linear scanner instead of a backtracking regex, with the same results.
