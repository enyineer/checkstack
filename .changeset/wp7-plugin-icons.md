---
"@checkstack/common": major
"@checkstack/ui": minor
"@checkstack/auth-common": major
"@checkstack/auth-frontend": minor
"@checkstack/gitops-common": major
"@checkstack/gitops-backend-api": major
"@checkstack/gitops-frontend": minor
"@checkstack/healthcheck-common": major
"@checkstack/healthcheck-backend-api": major
"@checkstack/healthcheck-frontend": minor
"@checkstack/integration-common": major
"@checkstack/integration-frontend": minor
"@checkstack/notification-common": major
"@checkstack/notification-frontend": minor
"@checkstack/oncall-common": major
"@checkstack/telemetry-common": major
"@checkstack/voice-common": major
"@checkstack/voice-backend-api": major
"@checkstack/voice-frontend": minor
"@checkstack/ai-common": major
"@checkstack/problems-common": major
"@checkstack/problems-backend": minor
"@checkstack/automation-backend-api": major
---

A plugin can show its own logo without a core edit (H12).

BREAKING CHANGES:

- New `PluginIcon = IconName | { svg: string } | { url: string }`, `pluginIconSchema`, `sanitizeSvg({ svg })` and `isAllowedIconUrl({ url })` in `@checkstack/common`. `RegistryDefinition.icon`, `registryMetaDtoSchema.icon` and every registry, strategy, provider, kind, flow-node, problem-kind, AI tool and automation outcome `icon` field widen from the closed lucide/brand name (or a bare string) to `PluginIcon`; code that read these fields as an icon NAME must handle `{ svg }` / `{ url }` (render with `DynamicIcon`).
- `DynamicIcon` (`@checkstack/ui`) now takes a `PluginIcon`; `{ svg }` is sanitized and rendered inline, `{ url }` as an `<img>`. `ActionCard`, `ConnectorTypePicker`, `ProviderCard` and `ProviderTypeIcon` icon props are `PluginIcon`.
- The wire schema of the affected `icon` fields changed from a string to a string-or-object union; `api-snapshots` were regenerated with `--accept-breaking` (RC phase).
