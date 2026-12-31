---
"@checkstack/healthcheck-backend-api": minor
"@checkstack/healthcheck-execution": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-frontend": minor
"@checkstack/test-utils-backend": minor
---

A plugin can contribute templates to a strategy it does not own with `healthCheckTemplateExtensionPoint`, and a template item can carry its own starting `assertions` (the editor seeds them instead of the collector defaults). `@checkstack/test-utils-backend` gains `describeItOptIn` for suites that need a heavy opt-in compose service, and the compose stack gains a drifted second CoreDNS and an opt-in k3s profile.
