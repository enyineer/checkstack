# WP5b status: gitops stream

## Changed APIs (old -> new)
- New `@checkstack/gitops-backend-api`: `entityKindExtensionPoint` + handle `GitOpsKindExtensionPoint` (was the whole `EntityKindRegistry` in gitops-common), `EntityKindDefinition*`, `EntityKindExtensionDefinition`, `ReconcileContext` (logger = platform `Logger`), `KindSpecIssue`, `KindDeleteFn`, `KindDeletion`, `SpecSchemaDocumentation*`, `KindDocsInput`/`KindExtensionDocsInput` (+ `resolveKindDocs`), `gitopsProviderTypeExtensionPoint` + `GitOpsProviderType`, `GitOpsProviderPreviewArgs`, `Scraper` types, `gitopsHooks`. gitops-backend exports no contract (only the default plugin and test support `createEntityKindRegistry`, `validateKindDocs`).
- `gitopsProviderTypeExtensionPoint.registerProviderType(t)` -> `register(t)`. Provider type: `label`/`description` are `Text`; new `icon` (IconName), `storedConfig?: Versioned` (X5), `sourceUrl` per type; `secretFields` removed (derived from form `secret` fields); `preview` returns a plan object (JSON-checked).
- Provider type ids are `<pluginId>.<id>` (owned registry, "verify" with pre-qualified id; no built-ins). `GitHub`/`GitLab` are plugins `plugins/gitops-github-backend` (id `gitops-github.github`) and `plugins/gitops-gitlab-backend` (`gitops-gitlab.gitlab`) with their scrapers, forms and own `deriveGitHubSourceUrl`/`deriveGitLabSourceUrl`. Backstage type is `backstage.import`.
- gitops-common: removed `deriveSourceUrl`, `githubProviderForm`, `gitlabProviderForm`, entity-kind-registry types; `providerTypeInfoSchema` gains `icon`; `listProviders` gains `typeIcon`; `KindDescription` gains `label`, `icon`; settings keywords no longer name hosts.
- Kind definitions gain optional `label`, `description`, `icon` (Text/IconName); kind and extension docs take `Text` (resolved when described/served).
- gitops-frontend: `ProviderTypeIcon({ icon })` renders the type-declared icon via `DynamicIcon`; no host special-casing; empty state uses a generic branch icon.
- Callers migrated: catalog, dependency, anomaly, satellite, automation, healthcheck, slo, backstage (imports + package.json deps; unused `gitops-backend` deps dropped, catalog keeps it as devDependency for test registries).

## Migrations
`core/gitops-backend/drizzle/0007_pale_gargoyle.sql` (generated): `providers.config_version integer not null default 1`; then `qualifyIdsSql` for `providers.type`: github -> gitops-github.github, gitlab -> gitops-gitlab.gitlab, backstage -> backstage.import. Populated-DB check done on a throwaway postgres:16 (chain 0000-0006, rows github/gitlab/backstage/custom.x inserted, 0007 applied; result qualified for the three, `custom.x` untouched, config_version=1; re-running the UPDATEs is a no-op). Container removed afterwards.

## Guards / tests
- `scripts/gitops-no-builtin-hosts.test.ts`: gitops platform packages name no host literal/brand icon/`providerType ===`; registry module has no built-ins and no `idMode: "global"`.
- `scripts/registry-owned.test.ts` EXEMPT gained `core/gitops-backend-api` (contract package); `scripts/persisted-ids.b7.test.ts` hook module path updated.
- New/updated tests: provider-types (qualified ids, same local id in two plugins, duplicate naming plugin, uninstall, icon in listing, AI validator), provider-config (form-derived secrets, storedConfig versioning/migration on read), kind-registry (namespace shadowing throws, duplicate namespace names both plugins, Text docs/label resolution), per-plugin source-url/provider-type/scraper tests moved from gitops-backend/common.

## Docs
`developer-guide/backend/gitops/entity-kinds.md` (contract package, ownership of kind names, provider-type contract, Logger), `reference/how-to-contribute.md`, extension-catalog `gitops.md` and `all-extension-points.md` (hand-edited: the generator currently fails on other packages' missing JSDoc). docs-index NOT regenerated (lead does it).

## Changesets
`.changeset/wp5b-gitops-contract.md` (BREAKING CHANGES list), `.changeset/wp5b-gitops-docs-index.md`. Export snapshots regenerated (`generate:export-snapshots`); `api-snapshots/gitops.v1.json` regenerated with `--accept-breaking` (additive: `icon`, `typeIcon`; `type` max length widened).

## Considered and accepted
- Manifest `kind` / extension `namespace` stay UNQUALIFIED. They are the vocabulary users write in their git repositories (`kind: System`, `spec.healthchecks`) and key the provenance unique indexes; qualifying them would rewrite data outside our database. Safeguards instead: every kind/extension records its owning plugin, duplicates throw naming both plugins, and an extension namespace that shadows a base spec field now throws. (Registry keeps `idMode: "global"` for kinds/extensions deliberately.)
- G2 `convertFrom(prevApiVersion)` kind-spec migration hook: not added. It is purely additive (optional field on the definition) and v1 is the only version; adding it now would be dead surface. Existing `normalizeApiVersion` alias covers v1alpha1.
- G3 `plan/diff/export` hook, `KindDeletion` requiring `deleteProcedure` (needed for the declared grant release), `resolveEntityRef` returning `string | undefined`: additive/justified, unchanged.
- `preview` is typed `object` (JSON round-trip checked at the router) because Backstage's plan type lives in backstage-common as an interface; a structural record type would force a change there.

## Not done / notes for the lead
- `scripts/registry-id-stability.snapshot.json` (and test) cannot run now (`hostServices` missing from backend-api, another WP); once it runs it will list the new `gitops-github`/`gitops-gitlab`/`backstage` provider-type ids and may need `--update`.
- `bun run typecheck` could not be run clean repo-wide (other WPs' errors stop `tsgo -b` before gitops packages); I typechecked my packages and callers with a root-level non-composite tsconfig: 0 errors in gitops/backstage/caller kind files except imports of `ai-backend-api`/`notification-backend-api` owned by other forks (not yet resolvable) and healthcheck test errors from WP4.
- Pre-existing/other-WP failures seen: backstage `entity-link-provider` test (embed E4), `backend-api-surface` (secrets-backend-local), `plugin-facing-object-args` stale entries (WP4).
