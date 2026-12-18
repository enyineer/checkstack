---
"@checkstack/integration-backend": major
"@checkstack/secrets-backend": major
"@checkstack/telemetry-backend": major
"@checkstack/auth-backend": major
"@checkstack/storage-backend": major
"@checkstack/ai-backend": major
"@checkstack/automation-backend": major
"@checkstack/problems-backend": major
"@checkstack/triage-backend": major
"@checkstack/usage-reporting-backend": major
"@checkstack/tips-backend": major
"@checkstack/status-page-backend": major
"@checkstack/embed-backend": major
"@checkstack/command-backend": major
"@checkstack/dashboards-backend": major
"@checkstack/gitops-backend": major
"@checkstack/satellite-backend": major
"@checkstack/catalog-backend": major
"@checkstack/voice-backend": major
"@checkstack/oncall-backend": major
"@checkstack/notification-backend": major
"@checkstack/outbound-proxy-backend-api": major
"@checkstack/outbound-proxy-backend": major
"@checkstack/voice-speech-prefetch": major
"@checkstack/integration-jira-backend": major
"@checkstack/integration-webex-backend": major
"@checkstack/integration-teams-backend": major
"@checkstack/oncall-goalert-backend": major
"@checkstack/auth-ldap-backend": major
"@checkstack/auth-saml-backend": major
"@checkstack/auth-github-backend": major
---

Every registry is built on the owned registry: duplicate ids throw naming both plugins, spoofed namespaces are rejected where contributors pass qualified ids (embed, status-page, command, problems, tips, dashboards), and an uninstalled plugin's contributions are removed.

BREAKING CHANGES:
- A duplicate registration now throws instead of overwriting or keeping the first (queue and cache backends, secret backends, storage adapters, auth strategies, readiness probes, satellite capabilities, status-page widgets, voice engines, AI system scope, health-state provider, template filters).
- Integration providers implement `testConnection({ config })` and return `ConnectionTestOutcome`.
- Registry classes take `{ ..., owner }` object arguments; the extension point handles are unchanged.
