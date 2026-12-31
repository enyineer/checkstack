---
"@checkstack/backend-api": major
"@checkstack/automation-backend-api": major
"@checkstack/gitops-backend-api": major
"@checkstack/triage-backend-api": major
"@checkstack/voice-backend-api": major
"@checkstack/storage-backend-api": major
"@checkstack/notification-backend-api": major
"@checkstack/outbound-proxy-backend-api": major
"@checkstack/embed-backend-api": major
"@checkstack/problems-backend-api": major
"@checkstack/frontend-api": major
---

Every plugin-defined id now carries a REQUIRED human name, so the UI never has to show a raw id.

BREAKING CHANGES:
- `FilterDefinition.label` (automation-backend-api), `ReadinessCheck.label` and `PluginReadinessCheck.label` (backend-api), git-ops `EntityKindDefinition.label`, `TriageIssueSource.title`, `TriageTaskSource.title`, `TriageTimelineProvider.title`, `CallConversationEngine.displayName`, `StorageNamespaceDefinition.title`, `ProblemMuteSource.noun` and `NotificationAcknowledgeAction.label` are required (previously optional and defaulted to the id or the name).
- New required fields: `PinnedArtifactProvider.label` (outbound-proxy-backend-api), `EntityLinkProvider.label` (embed-backend-api) and `PublicHostResolver.label` (backend-api).
- `HomeSectionMetadata.title` and `DashboardSectionMetadata.title` (frontend-api) are required.
- Add the missing field to every registration; see `plans/problem-page/NAME-INVENTORY.md` for the full before and after.
