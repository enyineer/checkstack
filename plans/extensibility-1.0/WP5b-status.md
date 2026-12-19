# WP5b status (status-page, dashboards, embed, command, gitops, ai, telemetry, tips, usage-reporting, pluginmanager, WP9)

Per-stream detail files (full old->new API lists, migrations, guards, "Considered and accepted"):
WP5b-status-gitops.md, WP5b-status-ai.md, WP5b-status-statusembed.md, WP5b-status-dctu.md, WP5b-status-telepm.md.

## Needs lead sign-off
- gitops: manifest `kind` and extension `namespace` stay unqualified (user-authored names in git repos, key the provenance unique indexes). Ownership recorded, duplicates throw, shadowing throws. Provider type ids ARE qualified with a data migration.
## Open for lead (generators / other WPs)
- Run `bun run generate:extension-catalog` (blocked earlier by missing JSDoc) then `bun run generate:docs-index`; add the ai-backend docs-index patch changeset (wp5b-ai-docs-index.md / wp5b-gitops-docs-index.md exist).
- registry-owned guard: healthcheck-backend-api and outbound-proxy-backend-api flagged (other WPs' packages need EXEMPT entries or owned registries).
- WP5a must remove `provideSystemDeletions` in ai-backend-api/src/system-scope.ts and status-page-backend-api seam (left untouched on purpose).
- registry-id-stability snapshot likely needs updating for new ids (gitops-github.github, gitops-gitlab.gitlab, backstage.import) once it can run.
