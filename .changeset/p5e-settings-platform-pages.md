---
"@checkstack/gitops-common": minor
"@checkstack/gitops-backend": minor
"@checkstack/gitops-frontend": minor
"@checkstack/api-docs-common": minor
"@checkstack/api-docs-frontend": minor
"@checkstack/pluginmanager-common": minor
"@checkstack/pluginmanager-frontend": minor
"@checkstack/integration-common": minor
"@checkstack/integration-backend": minor
"@checkstack/integration-frontend": minor
"@checkstack/script-packages-common": minor
"@checkstack/script-packages-backend": minor
"@checkstack/script-packages-frontend": minor
"@checkstack/satellite-common": minor
"@checkstack/satellite-backend": minor
"@checkstack/satellite-frontend": minor
"@checkstack/announcement-common": minor
"@checkstack/announcement-backend": minor
"@checkstack/announcement-frontend": minor
---

GitOps, Integrations, Announcements, Plugins, Satellites, Script packages and Developer tools settings pages.

- GitOps (`/settings/gitops`): Providers and Sync status tabs. GitOps secrets are managed on Settings > Secrets; `/gitops/secrets` redirects to `/settings/secrets?usedBy=gitops`.
- Developer tools (`/settings/developer`): the API reference plus the GitOps kind registry as a section (`/settings/developer/kind-registry`, from `/gitops/kinds` and `/settings/kind-registry`).
- Script packages: Packages and Sandbox are tabs of one page (`/settings/script-packages`, `/settings/script-packages/sandbox`).
- Plugins, Integrations, Satellites and Announcements are registered through settings descriptors and use `SettingsPageLayout`.

BREAKING CHANGES:

- The GitOps page no longer has a Secrets tab (`SecretList`, `SecretEditor` and `SecretRotateDialog` were removed); manage secrets on Settings > Secrets. `/gitops/secrets` redirects to `/settings/secrets?usedBy=gitops`.
- `@checkstack/gitops-common`: `gitopsRoutes.routes.providers`, `.status` and `.secrets` are removed. Use `gitopsRoutes.routes.home` (`/settings/gitops`) or `gitopsRoutes.routes.section` with `{ section: "providers" | "status" }`. The old `/gitops/providers`, `/gitops/status` and `/gitops/secrets` URLs redirect.
- The kind registry moved to `/settings/developer/kind-registry` (`gitopsRoutes.routes.kinds`); the old `/gitops/kinds` and `/settings/kind-registry` URLs redirect.
- Script sandbox is no longer a separate sidebar entry (a tab of `/settings/script-packages`).
