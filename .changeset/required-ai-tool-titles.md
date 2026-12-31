---
"@checkstack/ai-backend": major
"@checkstack/ai-common": major
"@checkstack/ai-frontend": major
"@checkstack/announcement-common": minor
"@checkstack/anomaly-common": minor
"@checkstack/api-docs-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-common": minor
"@checkstack/automation-backend": minor
"@checkstack/automation-common": minor
"@checkstack/cache-common": minor
"@checkstack/catalog-common": minor
"@checkstack/command-common": minor
"@checkstack/common": major
"@checkstack/dashboards-backend": minor
"@checkstack/dashboards-common": minor
"@checkstack/dependency-common": minor
"@checkstack/embed-common": minor
"@checkstack/gitops-common": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-common": minor
"@checkstack/incident-common": minor
"@checkstack/integration-common": minor
"@checkstack/logstream-backend": minor
"@checkstack/logstream-common": minor
"@checkstack/maintenance-common": minor
"@checkstack/metricstream-common": minor
"@checkstack/navigation-common": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-common": minor
"@checkstack/oncall-common": minor
"@checkstack/outbound-proxy-common": minor
"@checkstack/pluginmanager-common": minor
"@checkstack/problems-common": minor
"@checkstack/queue-common": minor
"@checkstack/satellite-common": minor
"@checkstack/script-packages-common": minor
"@checkstack/secrets-common": minor
"@checkstack/slo-common": minor
"@checkstack/status-page-backend": minor
"@checkstack/status-page-common": minor
"@checkstack/storage-common": minor
"@checkstack/telemetry-common": minor
"@checkstack/theme-common": minor
"@checkstack/tips-common": minor
"@checkstack/tracestream-common": minor
"@checkstack/triage-common": minor
"@checkstack/updates-common": minor
"@checkstack/usage-reporting-common": minor
"@checkstack/voice-common": minor
"@checkstack/backstage-common": minor
---

Every AI tool now has a REQUIRED, plugin-written human title, and the platform no longer guesses a tool's name from its id.

`ai.title` is required on every contract `ai` exposure (`AiReadTool` and `AiWriteTool`), `AiTool.title` and `AiToolDescriptor.title` are required, and every shipped tool (638 projected from contracts, 33 hand-authored) now names itself ("List systems", "Search documentation", "Propose a health check"). The chat status line, the confirm and applied cards and the MCP `title` show it. The chat resolves titles through the new `getToolTitles` read, and a tool the registry no longer knows (an old stored conversation) shows as "Unknown tool", never its id. Stored conversations still render.

`bun run check:ai-surface` and `scripts/display-name-required.test.ts` now fail on a tool with an empty title, a title that is just the id (or the id read as words), an identifier-looking title, or a title another tool already uses.

BREAKING CHANGES:
- `title` is required on `ai: { effect, ... }` (read, mutate and destructive tools) in every contract, on `AiTool` / `RegisteredAiTool`, and on `AiToolDescriptor`.
- `defineSettings({ ai })` takes `{ get: { title, description }, update: { title, description } }` instead of two description strings.
- ai-backend: `humanizeToolName` is removed; `describeMcpTool` uses the tool's own title.
- ai-frontend: the id-to-label tables (`toolActivityLabel`, `KNOWN_LABELS`, `ACTION_VERBS`) are removed; `ConfirmCardView` and `AppliedCardView` take a required `toolTitle`.
- ai-common: new `getToolTitles` RPC (`ai.chat.use`).
