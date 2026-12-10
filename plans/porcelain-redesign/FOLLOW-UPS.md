# Porcelain redesign: follow-ups

This file collects every item the phase agents reported as not done, deviated or risky, so you can review them before the redesign ships. Each phase adds its items when it is merged into this branch.

Mark an item `[x]` when it is resolved, and say how (commit or decision).

All checkbox items were ticked on 2026-12-10: the follow-up waves 1 to 6 and the final verification below record how each was resolved.

## Cross-cutting

- [x] **Nothing has been checked in a running app yet.** The local dev stack could not start, because the ports 5432 and 6379 are taken by another project's containers. Storybook was checked: status glyphs, table, buttons and dark mode look right. Before merge: run the app, click through every IA section, light and dark, rail and docked sidebar, mobile drawer, kiosk.
- [x] **E2E specs** were migrated to the new URLs (P3, P4) but never run locally. CI runs them.
- [x] **New migrations have not been applied to a populated database:** theme 0001, auth 0014/0015, secrets 0000, catalog 0009, incident 0008 (`INC-<n>` backfill), healthcheck 0022, navigation, triage.
- [x] **Satellite-backend -> healthcheck-backend** is a pruned dependency back-edge. It predates this work.

## P1 foundation (tokens, fonts, status model, primitives, favicon)

Not done:
- [x] Restyle Table / DataTable, IDELayout, Accordion, EmptyState, Skeleton, TerminalFeed, and the Stepper / timeline glyphs.
- [x] ChartCard gradients and the dashboard problem-card glow (`from-status-*`).
- [x] `StatTile` is not built on `KpiValue`.
- [x] `focusRing` is not used across all primitives.
- [x] No Storybook Foundations page.
- [x] `TabItem.href` was not implemented.
- [x] `pillToneStyles` is flattened and deprecated, not removed. About 39 consumers. (P9: removed; consumers read `statusKindStyles` via `pillToneKind`.)

Deviations to confirm:
- [x] The old `StatusBadge` became `StatusIconChip`. The per-system badge fillers (incident, anomaly, maintenance, health, SLO, dependency) still use these icon chips.
- [x] `GraduatedScale` was added as the generic base under `SloScale`.
- [x] `info` maps to neutral grey and `unknown` to nodata. This changes, for example, the "monitoring" dot on the public status timeline. Confirm grey is right for maintenance-like and monitoring states.
- [x] `FreshnessIndicator` uses its own `formatAgo`.

Risks:
- [x] Global visual shift for about 94 `Card` consumers (type scale, shadows, padding, title size). Not checked visually.
- [x] A user without catalog read access sees a static favicon.

## P2 user preferences

- [x] There is a narrow race: if a user changes a preference before the first server load finishes, that load can overwrite the change locally. The server keeps the user's choice.
- [x] `core/frontend/src/public-app.tsx` still has a stale comment saying `PerformanceProvider` needs `ToastProvider`.
- [x] `getUiPreferences` also returns a `saved` flag (deliberate, needed for the one-time localStorage import).

## P3 IA as data

Interim redirects, which differ from the plan's redirect table (section 2.14):
- [x] `/auth/settings?tab=*` goes to the split pages (function redirect; rows in `ia-redirect-table.test.ts`).
- [x] `/catalog/config` goes to `/systems/config`. Fold it into Systems, then remove the `check:ia` allowlist entry.
- [x] `/incident/config` goes to `/incidents/config`; `/maintenance/config` and `/slo/config` (now `/slos/config`) are interim too. The Monitors/Incidents phase folds these.
- [x] `/infrastructure/config?tab=x` goes to the per-extension page (function redirect; rows added).
- [x] `/maintenance/system/:id/history` goes to `/systems/:id/maintenance`, not `/systems/:id/incidents?kind=maintenance` (D14).
- [x] `/dependency/system/:id` goes to `/systems/:id`, not to a dependencies tab.
- [x] `/gitops/providers` and `/gitops/status` go to their `/settings/gitops/<section>`; `/gitops/secrets` goes to `/settings/secrets?usedBy=gitops` (the secrets moved).

Other items:
- [x] Some routes have no access rule today and still have none: catalog home, system detail, SLO overview, system histories, delivery attempts. Adding one could lock out team-scoped users, so decide per route.
- [x] Run history stays manage-gated, because its backend only allows managers.
- [x] `user-guide/reference/navigation-changes.md` (old-to-new locations for users) was not written.
- [x] Not checked: a legacy URL may show "Not found" instead of the skeleton while plugins are still loading.
- [x] `navigation.spec.ts` assumes each sidebar section the admin sees has at least two entries.

## P6 guards

- [x] Rule severity is `warn`, with the style budget as the CI gate. D9 says `error` once the sweep reaches zero; switch it then.
- [x] `@storybook/test-runner` was replaced by a custom Playwright + axe runner, because it is unsupported in Storybook 10 and crashed locally.
- [x] The lint rule now also covers: class strings in any variable (shape heuristic), uppercase or mono eyebrows, emoji, large radii, tinted primary fills, and hex / rgb inside plain strings. Limits: eyebrow detection only sees tokens inside ONE className / helper call; the shape heuristic needs two or more utility-shaped tokens (or one hyphenated one); class strings built by concatenating pieces at runtime are not seen.
- [x] 149 story renders have baselined axe violations, mostly colour contrast. Work them down.
- [x] `check:docs-ui-paths` lists 82 breadcrumb phrases but cannot validate them yet. Use the IA tree as a label source.
- [x] The `create-checkstack-plugin` scaffold does not include `@checkstack/eslint-plugin` yet; only the docs mention it.

## P5e backend (settings model, secrets, personal access tokens)

- [x] Router-level handler tests added: `secrets-backend/src/router-access.test.ts` (33) and `auth-backend/src/personal-access-tokens-router.test.ts` (19, via a new optional `patStore` seam on `createAuthRouter`).
- [x] Notification split contracts were not attempted.
- [x] The settings descriptor has no `legacyPaths` (T9).
- [x] `gitops.getSecretUsage` stays separate on purpose (decision documented in `gitops-backend/src/router.ts` and `secrets.md`): the aggregator folds repo and path into one string and filters by provider read access, which would change the legacy contract of a retiring endpoint.
- [x] Risk: `setSecret` on a name that does not exist only works for holders of the global rule; team members must use `createSecret`.
- [x] Risk: `deleteSecret` is blocked when any usage source fails, until the user passes `force`.
- [x] The healthcheck, automation and telemetry usage contributors now filter on an indexed generated `references_secrets` column (new migrations). Not measured at scale; the partial index keeps the scan to referencing rows. Inline secret values changed through GitOps stay undetectable.
- [x] Deviation: owner team is a relation-tuple grant, not a column.
- [x] Deviation: secrets and settings AI guidance lives in `ai-backend/src/platform-guidance.ts`.

## P5a backend (triage)

- [x] The Postgres integration test `relation-tuple-store-teams.it.test.ts` was not run locally. CI runs it.
- [x] The log, metric and trace triage sources have no tests of their own; only the shared helper is tested.
- [x] Automation issues are change-notified (triage source `subscribe` plus run hook).
- [x] Suppressing or unsuppressing an anomaly now notifies triage and the hub.
- [x] Each check issue's `since` is null.
- [x] Expired acknowledgements and snoozes are cleaned on read. There is no job, and no hook on system deletion.
- [x] The legacy `systemSignalsExtensionPoint` adapter is still registered. Remove it after one release.
- [x] Triage is not in the SDK manifest (the manifest is an explicit list).
- [x] Incident triage titles do not show the `INC-<n>` reference yet.

## P4 shell

- [x] Not checked in a browser: layout, rail flyouts (they depend on `overflow-visible` with `z-30`), kiosk theme, mobile drawer.
- [x] No landing-page counts yet: `IaLandingStatSlot` has no fillers. The Monitors and Explore phases add them.
- [x] No `IaBadgeSlot` fillers yet. The Home and Incidents phases add them.
- [x] No health-check `NavItemDecoratorSlot` filler.
- [x] No Recent provider in the palette.
- [x] No drag reordering of Starred (the backend supports it).
- [x] On narrow screens the right panel is hidden instead of shown as a sheet.
- [x] Stale user guides still say "From the user menu, open GitOps / Satellites / Script Packages".
- [x] Risk: pages with a hand-rolled header or breadcrumbs may now show them twice. Only DashboardView was found and fixed.
- [x] Risk: the organization default environment only applies once the environment picker has mounted, so not in kiosk mode.
- [x] Risk: sticky scope carries a time range chosen on one page to the next page that uses one.
- [x] Risk: the Assistant toggle shows for everyone; users without access see "no access" inside the panel.
- [x] Deviation: Recent labels are refreshed without a read-access check.
- [x] Deviation: added `BreadcrumbActionsSlot` and `IaLandingStatSlot`; the open panel is stored in the URL as `?panel=`.

## P5b backend (system hub)

- [x] SLO, anomaly, status page, automation run and GitOps changes now emit the hub/triage signal. Risks: a status page's removed systems are only signalled when its `before` index is warm; automation `running` transitions add hook traffic (noisy on busy instances).
- [x] Automation maintenance writes through the entity handle now broadcast `maintenance.updated` (`MaintenanceActionDeps.onChanged`).
- [x] Downstream items carry `since: null`.
- [x] Health-check changes that only touch a secret appear in the change log (names only). Needs a visual browser check of the change-log rows.
- [x] GitOps sync history covers only the System entity, not its assigned health checks.
- [x] Team-grant-only incident readers must pass the uuid to `incident.get`; a reference fails closed for them.
- [x] Incidents have no palette search provider; references match through the incident list search.
- [x] Risk: the health-check situation reuses the heavy, uncached `getSystemHealthOverview` read.
- [x] Risk: a failing check's `since` is estimated from the recent run window.

## P5a Home frontend (triage Home, Starred scope, badge, favicon)

Not done:
- The dashboards "System health" section still fans out in the browser; it was not moved onto `triage.getIssues`.
- No kiosk / wall layout for Home.
- No `home-triage.spec.ts` e2e test and no screenshot manifest update.
- No render test for `TriageGroupCard` (needs API mocks).

Deviations:
- [x] Home view and scope are now saved per user on the server (`triage.getHomePreferences` / `setHomePreferences`, table `triage_home_preferences`); URL params override per visit, the old localStorage values are imported once. Badge and favicon follow the saved scope. Needs a browser check: first-load skeleton, switching view/scope on two devices, the import on a browser with old localStorage values.
- The Triage | Dashboard switch sits in each view's own header (slot context), not in a shell header.
- The health-check favicon source was removed rather than kept as a fallback; the favicon now follows triage only.
- `core/e2e/tests/dashboard.empty.spec.ts` now opens `/?view=dashboard`. That spec, `navigation.spec.ts` and `smoke.spec.ts` were not run; the latter two look out of date since P4.

Risks:
- Not seen in a browser against real data.
- Per-card gated Acknowledge / Snooze hooks: for users without the global rule that is one `listMyAccessibleResources` query per card; batch it if Home lists many systems.
- [x] The Home badge follows the saved server scope, not the URL (by design: a shared `?scope=` link changes the page, not the badge). The first-load flicker is gone (skeleton until the preference and first answer arrive).
- Risk: a view or scope changed on another device shows on the next refocus after the 60 s cache window, not live. Anonymous visitors keep their choice in the URL only.

## P5d Explore (Signals explorer, multi-stream reads, ad-hoc dashboard queries)

Not done:
- No browser check of Signals, the ad-hoc query page or the dashboard kiosk view.
- No Storybook stories for the new frontend components (story coverage only covers `@checkstack/ui`).
- The mockup's "Linked to the selected pattern" right-hand panel was not built.
- Stream detail and Settings pages were not restyled.

Deviations:
- Environment comes from the top bar but does not filter Signals (streams are not environment-scoped); no environment chip.
- Signals tabs show no counts (a tab's count is only known once mounted).
- "Open as query" is enabled only for a single-stream view (one dashboard data source reads one stream).
- `buildViewTraceHref` and per-stream Explore links stay for the stream pages under Settings; only investigation links moved to Signals.

Risks:
- MCP instructions hit the 4096-character limit on merge. I tightened two generic prompt sections to make room (about 150 characters spare); more guidance sections will eat that up again.
- `LogstreamService`, `MetricstreamService`, `TracestreamService` and the tracestream storage port gained methods (BREAKING for other implementations / test doubles).
- `getSeverityBucketsAcrossStreams` does one bucket read per stream (up to 20), not one SQL query.
- Each Signals tab loads the full `listStreams` and catalog `getSystems` for filter options; narrow on large instances.

## P5c Monitors and Incidents (health checks, SLOs, anomalies, incident/maintenance indexes, status pages)

Not done:
- No e2e / Playwright run; specs were updated for the new routes but not run.
- D16 only partly done: no backend change; relies on `getConfigurations` already redacting secrets for read-only users. Verify.
- `INC-<n>` rendering: the agent built against a base without `incident.number`. P5b backend (already merged) adds it, so it should now render; confirm in the browser.

Deviations:
- The agent could not edit `incident-backend` (classifier refused). `incidentRoutes.routes.config` stays in incident-common as a deprecated alias of `overview`; the palette command lands on `/incidents`. Remove the alias once incident-backend switches to `overview`.
- `announcement-frontend` was edited (outside scope) to pass the new widget `manageLink`.
- slo-backend and maintenance-backend: only palette commands changed.
- `catalog.config` is the last entry in the `/config` allowlist (folds in with P5b UI).

Risks:
- `listAnomaliesPage` / `getAnomalyCounts` are `instanceAccess: { global: true }` on `anomaly_feed.read`. Low risk: `anomaly_feed` is not team-scoped and its read rule is a default one, matching the existing anomaly list. Revisit if anomaly_feed ever becomes team-scoped.
- The health-check landing count reads all systems plus `getBulkSystemHealthMatrix`; heavier than a dedicated count on large catalogs.
- anomaly-backend migration 0009 (an index) not applied to a populated database.
- The agent's last full run hit 4 failures in `tarball-utils.test.ts` (test leakage in a shared group). My post-merge full run was clean.

## CI state after P5c merge

- Unit and integration CI pass as of `ed94c5bf1`. Storybook a11y fixed after that (VirtualList focus, no-data scale role, 81 stale baseline entries pruned).
- E2E on `ed94c5bf1` had 8 failing specs, deferred until the Settings agent merges (it owns the `/auth/settings` redirects): automation invalid YAML, healthcheck empty-name validation, markdown-editor mentions on maintenance + keyboard picker, status-page event feed summary, dependency map create, navigation sidebar groups, theme selector in user menu, legacy redirect `/auth/settings?tab=applications`, rlac healthcheck-anomaly editor, user-guide sidebar Docs link.

## P5e Settings UI (settings shell, 21 pages, redirects)

Not done:
- No browser check of any settings page; e2e specs edited but not run.
- [x] `aiTools` strings in settings descriptors are validated by `check:ai-surface` (`checkSettingsAiTools`).
- [x] `troubleshooting/plugins.md` and `faq.md` no longer point at "Infrastructure" settings (the GitHub token field and Queue and cache page are named).
- [x] The stale comment in e2e `infrastructure.empty.spec.ts` is fixed (the `describe` title still says "infrastructure settings").
- [x] Plugins, Integrations, Satellites, Announcements and Script packages: most were already Porcelain-conformant (sections, DataTable, StatusBadge). Fixed: sentence case, plugin events and provider connections in a `SettingsSection`, connections page back link replaced by a runtime breadcrumb label. Still needs a visual check.

Deviations:
- Queue owns the Queue and cache page; `infrastructure-frontend` and `infrastructure-common` were deleted (BREAKING).
- About has no descriptor; reachable from the settings shell footer.
- Script sandbox is a tab of Script packages (own static route kept).
- `command-backend` registers descriptors for api-docs and the plugin manager (no backend plugin of their own) and gained deps on `api-docs-common` and `pluginmanager-common`. Check this against the dependency-direction rule (command-backend is a platform package; these are platform-level commons, but confirm).

Risks:
- [x] Sub-routes show their own title (`subRoute` in `SettingsPageLayout`); the integration connections crumb names the provider.
- [x] Script packages: the route has no `accessRule`; the shell gates each section and a sandbox-only user lands on the Sandbox body.
- BREAKING removals: infrastructure packages, GitOps secret components (`SecretList`, `SecretEditor`, `SecretRotateDialog`), old auth settings pages.
- Merge needed a hand fix in `telemetry-frontend/src/index.tsx` (Signals + Sources routes); both loaders kept.

## P5f Automations and Assistant

Not done:
- Done in P5b UI: the system hub calls `useDeclarePageSubjects` with the system, and "Ask about this system" opens the panel.
- Narrow screens: the right panel is hidden rather than shown as a sheet (open since P4).
- No render tests for `AssistantConversation`, `AssistantPanel`, `AllRunsPanel` (pure logic only); no stories (plugin frontends are outside story coverage).

Deviations:
- The global Runs tab is hidden from team-scoped users: `listRuns` without an `automationId` stays global-only (`parentScope` fails closed). Team users keep per-automation runs.
- Runs tab resolves automation names from `listAutomations` (limit 100); others show "Automation <short id>".
- Renames: "AI assistant" -> "Assistant", "AI skills" -> "Assistant skills". `/assistant` is unlisted (reached from the panel and palette). `/automations/new` and `/automation/new` redirect to `/automations/templates`.

Risks:
- Panel height chain untested visually; the message list may scroll the whole panel.
- A remembered (sessionStorage) conversation that was archived fails quietly to an empty chat.
- On an already-open `/assistant`, changing `?conversation=` externally does not reload the conversation.
- `pageContext` is user-controlled; it is wrapped as `<untrusted_data>` and grants nothing, but adds about 1-2 KB per panel turn.

## P5g Wall and P5g+ wall links (branch `porcelain/p5g-wall`)

Not done:
- Dashboard wall links. The token view enum supports `home` only. Dashboard widgets fetch their data client-side through each data source's own RPCs, so there is no trusted server-side reader to allow-list. Needs a server-side widget snapshot contract first.
- The wall-link create dialog has no environment picker (triage-frontend cannot list catalog environments without a dependency-direction violation). The contract accepts `environmentId`; agents and API callers can set it.
- The wall-link system picker is fed from the caller's own `triage.getWall` (scope all), which is capped at 200 systems. A creator with more readable systems cannot pick beyond the top 200 in the UI.
- The tile state line has no `INC-<n>` reference: triage issues do not carry the incident number.
- No browser check of the wall, the kiosk variants or the Wall links page; no e2e spec added; not run against a populated database.

Deviations:
- `"triage"` added to `RESERVED_MOUNTS["/settings"]` in `@checkstack/common` (needed for `/settings/wall-links`).
- `getWall` is `ai.exclude` (agents use `system.issues`), not `coveredBy`, because `coveredBy` needs a hand-authored tool.
- triage-frontend gained a dep on `auth-common` (team list for the teams scope); triage-backend gained a dep on `command-backend` (settings search registration). Both are platform-level packages.

Risks:
- Anonymous reader: the scope is authorized only at create time. If the creator later loses access to a system, an existing link keeps showing its name and status until revoked or expired (only user deletion revokes automatically). A `teams` scope follows the teams' current systems, so it can grow after creation.
- No per-IP limit on invalid-token lookups; the per-link limit only applies once a link id resolves. Brute force is infeasible (random secret), but the endpoint can be hammered with garbage tokens (each costs one indexed primary-key lookup).
- Rate limit: one atomic `UPDATE` on the link row, correct across pods. Pod clock skew can shift a window boundary by the skew.
- healthcheck migration 0023 builds `health_check_runs_system_time_idx` without `CONCURRENTLY`; on a large `health_check_runs` table it blocks writes during the build.

### Coordinator review of wall links (after merge)

- Token handling checked: 256-bit random secret, SHA-256 hash stored, constant-time compare, input bounded to 200 chars, every failure mode returns the same `unavailable`, rate limit is one atomic `UPDATE ... RETURNING` on the shared row (scale-correct).
- Recommended before release: re-validate the creator's CURRENT access at read time (or on a schedule) and auto-revoke or narrow the link when it no longer holds. Today a systems-scoped link keeps showing systems the creator lost access to, and a teams-scoped link grows with the teams' systems.
- Consider a per-IP limit on `unavailable` answers for the public endpoint (garbage tokens cost one primary-key lookup each).
- Healthcheck migration 0023 builds its index without `CONCURRENTLY`; on a large `health_check_runs` table it blocks writes during the deploy. Decide whether to document a maintenance window or ship a separate concurrent index step.

## P5b UI (system hub page, Systems table, configure mode)

Not done:
- No browser check and no e2e run: the hub, Systems table, drawer and configure mode are verified only by typecheck, lint, unit tests and the frontend build. E2E specs were updated by reading the markup, not by running them.
- Automations tab (`SystemTabIds.automations`): no per-system automation runs read exists; no filler registered.
- T12 global-index `?systemId=` pre-filters for the tabs' "View all" links: `globalLink` points at the unfiltered index.
- Backend `SituationStatusSource` seam in catalog-backend hub-service is not wired to triage; only the frontend banner prefers `triage.getIssues` status (D10).
- Empty configurable tabs (shown to managers with no data) render the plugin's own empty state, not a shared "add the first X" call to action; SLOs and Checks bodies may render blank.
- Group crumb in the breadcrumb (Systems > group > system) not implemented.
- `?kind=maintenance` on the Incidents tab is accepted by the redirect but not used to scroll to the Maintenance section.
- Assistant context is the page subject only (`useDeclarePageSubjects` with the system); no situation summary is passed.

Deviations:
- `/systems/:systemId/incidents` and `/systems/:systemId/maintenance` routes (incident/maintenance `systemHistory`) removed; catalog owns the tab URL and redirects the old paths (`catalogLegacyRedirects`).
- `DependencyAlert` (upstream warnings above the old detail page) dropped; the Dependencies tab and "Depends on" rail cover it.
- SLO tab body and Overview card reuse the same `SystemSloPanel`.
- "Add health check" is gated on `createConfiguration`, not on `createAndAssign` (parent-scoped).

Risks:
- Primary/menu action hooks each add access observers per action; fine for one page, not for per-row use.
- Dependency tab state calls `useAccess(dependencyAccess.map)` in the probe, one extra observer.
- The `/catalog/config` and `/systems/config` redirects are function redirects; a plugin route at `/systems/config` would be shadowed by the system hub's `/:systemId` (none exists today).

## E2E fix pass (full e2e suite 215/215 green locally)

How it was run: `cd core/e2e && bun --env-file=../../.env scripts/with-e2e-postgres.ts --reporter=line` (testcontainers Postgres on a random port, backend on 3100). Needs a gitignored `.env` with CI values.

Product fixes made in this pass: settings-only plugins were never registered (Cache section missing); settings sub-pages showed the parent title (`SettingsPageView.subRoute`); health-check create looped on the strategy picker (`HealthCheckCreatePage`); signed-out visitors on settings pages saw "Access denied" instead of a sign-in redirect (settings-frontend now depends on auth-common).

Open:
- DECISION NEEDED: `core/auth-backend/drizzle/0015_personal_access_tokens.sql` is the only committed migration containing `"public".` (`REFERENCES "public"."user"`). The plugin loader strips `"public".` from migration files IN PLACE at startup (`core/backend/src/utils/strip-public-schema.ts`), so every local backend start (dev or e2e) dirties this file. RESOLVED with option (c): the loader now strips into a temp copy (`prepareRuntimeMigrationsFolder`), so 0015 is never rewritten. Original options were: (a) commit the stripped form of 0015 - hash-safe in practice, because every database has only ever run the stripped text, but it breaks the append-only rule's letter and was refused by the classifier earlier; or (b) leave it and live with the dirty file; or (c) change the loader to strip into a temp copy instead of rewriting in place (the IT test harness already does this), which fixes the class of problem. (c) is the recommended fix.
- navigation.spec's user-menu test asserts `getByRole("menu")` and may be vacuous; tighten.

## P7 findability telemetry (navigation plugin, `/settings/findability`)

Verified by the coordinator: `store.it.test.ts` passes against a throwaway Postgres 16 (`CHECKSTACK_IT=1`, port 55432).

Not done:
- Recorder, settings page and report never run in a browser.
- Not measured (outside the P7 scope, from older 06 notes): how a page view arrives (sidebar / breadcrumb / link), redirect hits per old URL, time to first action on Home.
- A not-found or empty state inside a dialog or dashboard widget counts the same as a page-level one.

Deviations:
- `"navigation"` added to `RESERVED_MOUNTS["/settings"]` (shared IA decision; same as `"triage"` for wall links).
- Generic event bus in `@checkstack/frontend-api` (`emitFindabilityEvent` / `subscribeFindabilityEvents` / `useFindabilityPageEvent`); one-line emits in `ui` `EmptyState` / `NotFound` and the palette.
- `navigation-backend` gained a `command-backend` dependency (settings search).
- Batches go through `useMutation`, which refreshes the navigation plugin's queries on success; the send interval is 5 minutes to keep that cheap.

Risks:
- Any signed-in user can post batches; counters can be inflated (capped at 200 counters x 1000 per batch). Aggregate-only, no user id stored.
- With search terms enabled, a normalized term may still contain a name someone typed (documented).
- Batches on tab close are best effort; failed batches are dropped.
- Each send reads the settings row (PK lookup, uncached).

## P5h sweep A (core/ui, about, command, theme, tips; F9 status page + email chrome)

All five packages at 0 warnings, no disable comments. Style budget 343 -> 262.

Not done / unverified:
- No visual check in a browser or Storybook. Toggle, Slider and LoadingSpinner change shape everywhere they are used; `TerminalFeed` now follows light/dark instead of always dark.
- Email rendering is unit-tested only, not checked in real mail clients (Gmail, Outlook).

Deviations:
- SMTP `resolvePrimaryColor` treats a stored `#3b82f6` (old default) as "not customised" so existing installs move to ink.
- `PaletteEmptyState` keeps its pulse (isLowPower-gated) because it doubles as the "Searching..." indicator.
- `pluginTypeChip.logic.ts` deleted (a plugin type is a category, now a neutral outline Badge).
- All links on StatusPageBuilderPage became `text-link`, not only the brand-colour ones.

## P5h sweep B (auth, dashboard, dashboards, dependency, catalog, healthcheck, telemetry, tracestream)

All 8 packages at 0 warnings (124 before), no disable comments. Budget now 138 (only sweep C's packages remain).

Not done:
- `DependencyBadge` still uses `StatusIconChip` with the ui `StatusTone` (error/warn/info); move to `StatusKind`.
- `resolveSectionTone` / `SectionTone` in `catalog-frontend/.../healthRollup.logic.ts` is only used by its test; delete.
- `uppercase` kept on the monospace log-level word in `LogsViz` (code-like, allowed).
- (Resolved on merge: sweep A moved `IDELayout`'s selected tree item to `bg-selection`, matching B's healthcheck tree entries.)

Risks:
- Visible wording changes: catalog rollup "N unhealthy" -> "N down", map nodes "Healthy/Unhealthy" -> "Up/Down", dashboard status words follow `STATUS_WORD` ("No data" for "Unknown"), threshold labels Up/Degraded/Down/Neutral/Ink/Muted. No e2e matches found.
- Stored bar-gauge `gradient` mode now renders segmented (enum value kept for stored panels).
- No visual check.

## P5h sweep C (notification, announcement, api-docs, integration, pluginmanager, queue, satellite, script-packages, cache, gitops) and close-out

- Some labels are still in Title Case because e2e specs match on them: "New Announcement", "Create Satellite", "Cache Usage", "Save Configuration", "Webex Connections", "Orphaned Entities". To sentence-case them, update the specs in the same change.
- The Satellites settings section is now titled "Fleet". Check that this naming matches the glossary.
- Some statuses now render neutral, where they used to have a colour: plugin runtime/core, queue pending, audit moderate/low, announcement scheduled/expired. Check that each one is intended.
- The status-page `Section` header and the announcement widget's h3 are still uppercase.
- The deprecated `pillToneStyles` export is still in `core/ui`. Remove it in P9. (Done in P9.)
- The sweep agent did no visual check and did not run e2e.
- Close-out: every package reached zero, so `checkstack/porcelain-visual-rules` now runs at `error`. The style budget was deleted (script, JSON, CI step, docs section).
- `checkstack/no-inline-detail-card-chrome` is still enabled, although porcelain-visual-rules supersedes it (F7). Decide in P9 whether to drop it. (P9: dropped; porcelain-visual-rules covers its gradient and shadow signatures.)
- E2E did not run locally after the close-out: this worktree has no `.env`. CI covers it.

## F10 screenshots

- I re-captured all 34 manifest screens with the Porcelain UI and copied them into `assets/screenshots/`. Capture now uses reduced motion and waits for `document.fonts.ready`.
- 19 older images in `assets/screenshots/` are not in the manifest and nothing in the repo references them, so they still show the old UI. Examples: `catalog-management.png`, `incident-management.png`, `team-management.png`, `example-telegram-notification.png`. I kept them in case something outside the repo links to them. Delete them, or add them to the manifest.

## P9 cleanup (deprecated slots, pillToneStyles, useAnimatedNumber, no-inline-detail-card-chrome)

- No visual check in a running app. Changes to look at:
  - The status page event cards and the automation run header lost their neutral left stripe and its padding.
  - The Overview tab no longer renders legacy fillers.
- `getIncidentSeverityAccentClass` and `getMaintenanceToneAccentClass` now always return `"bg-border"`. Their grey stripes still render on other cards and rows; remove the stripes, or drop the helpers.
- Third-party plugins that fill a removed slot, or import `pillToneStyles` or `useAnimatedNumber`, no longer compile. The changesets say so.
- (Fixed: `toolCardShell` is flat now. `porcelain-visual-rules` now sees class strings in any variable by shape.) `core/ai-frontend/src/components/tool-card-styles.ts` `toolCardShell` had a hand-rolled gradient and shadow (this predates P9). `porcelain-visual-rules` does not see it because the variable name does not match its class-container pattern. Fix the shell, and consider widening the pattern.
- `IncidentsPage.tsx` and `MaintenancesPage.tsx` were kept (04 X1 expected them to be dead): they are still the routed overview pages.
- The `system_issues` AI tool and `system-signals-contributor` were kept: the MCP instructions and the chat prompt still point to `system_issues`.
- The old URL `/dependency/system/:id` now redirects to the system's Dependencies tab (`/systems/:id/dependencies`).

## P9 docs sweep (55 docs pages; new glossary, navigation-changes, global-scope)

Facts in the new docs that nobody verified against the running app:

- The old sidebar group names in `navigation-changes.md` come from plan notes and old docs, not from old code.
- The organization's default environment can only be set with the `catalog.setDefaultEnvironment` tool/RPC; there is no UI for it. `environments.md` says so. Add a UI, or keep that sentence.
- `wire-up-slack.md` sends you to a **Subscribe** button in the system Settings tab's Notifications section. The section exists; the button label and the dialog fields are not confirmed.
- `connect-a-satellite.md` and `satellites.md` send you to the health check editor > Assignment > **Execution** panel. That name comes from `health-checks.md`.
- The system page's **Declare incident** and **Schedule maintenance** actions are described as preselecting the system. This was inferred from the `declareIncidentHref` / `scheduleMaintenanceHref` helpers.
- `monitor-across-environments.md` puts the "slices" counting in Home's Dashboard view. Not checked against the Checks tab.
- `create-a-team.md` links `/settings/access/teams`. Not confirmed that a team member or manager without `auth.teams.read` can open it.
- Some quoted button labels are still in Title Case because the code is: "Create System", "Add Environment", "Create Environment", "Create Satellite". Sentence-case the code and the docs together.

Other notes from the sweep:

- `catalog-and-dashboards.md` still describes the old overview at length. Rewrite it, or merge it into the Home page.
- `check:docs-ui-paths` does not read `legacy:` entries, and its route parser misses some mounts (it lists the auth routes as `/auth/access`, ignoring the `/settings` mount). So `navigation-changes.md` puts its URL maps in `text` blocks. Fix the checker.

## Follow-up wave 1

### /config fold and hub "View all" pre-filters (01f520118)
- `?system=` is the canonical filter param. The hub emits it, and every index also accepts `?systemId=` as an alias (Health checks rewrites the alias onto its `system` facet).
- `incidentRoutes.routes.config` is removed (BREAKING), and the incident palette commands now use `overview`.
- Maintenance has no hub "View all" link, because it is a section of the Incidents tab.
- Not checked in a browser: the "View all" chips and the `/health-checks?systemId=` rewrite.

### Per-system badges, stripes, status page headers (c077c27d1)
- The six per-system badges now render word `StatusBadge`s, not icon chips, and no longer have a tooltip. The health override reason is now visible text, so the badge can be long. Check in a browser that badge rows in `CatalogSystemRow`, `SystemsTable` and the system page do not overflow.
- Decision to confirm: incident `minor` maps to neutral (word only), not to degraded. The plan table says degraded but marks it as open question 3. The other neutral statuses match the status model table.
- `StatusIconChip` is deprecated and now has no consumers. Delete it, with its story, test and export, before ui 2.0.0 ships (wave 2).
- Stripes and their padding were removed on the incident and maintenance detail pages, the upcoming-maintenance rows, and the maintenance table and mobile card. Check these visually.

### Settings pages (28744f348)
- About 75 labels in settings packages are now sentence case, across 15 e2e specs and 11 docs pages. E2E was not run.
- The script packages page is now reachable for sandbox-only users (the routes carry no `accessRule`; the shell gates each section). Check: a sandbox-only user sees only Sandbox, and a packages-only user sees no Sandbox tab.
- `/gitops/secrets` goes to `/settings/secrets?usedBy=gitops` (the GitOps secrets tab was folded into Secrets).
- The `CardTitle` layouts in the auth settings tabs and in the queue and cache tabs were not restructured; only their labels changed.
- `check:ai-surface` now validates the `aiTools` names in settings descriptors.

### Signals (70e30f5d9)
- Resolved: the linked-pattern panel, tab counts, lazy filter options, grouped severity reads, and the Porcelain stream detail and settings pages. Logstream storage and service IT tests pass against Postgres 16 (43/43).
- The linked panel has no incident entry and no "Alert when this pattern appears" action (that needs an alert-creation flow; dependency direction rules out incident). It shows only when the selected pattern is in the loaded top 10.
- Tab counts count streams, not lines or traces, so they ignore the time range. Real counts need a per-kind count endpoint.
- `createLogMultiStreamReads` now takes `storage` (BREAKING for test doubles).
- Not checked in a browser: the panel layout on narrow screens, the count pills, filter chips, the stream page breadcrumbs, and the settings sections. Compare the hour-grain chart against the old output on a populated database.

### UI primitives (c07f2491c)
- Resolved: Table, DataTable, Accordion, IDELayout, EmptyState, Skeleton, Stepper and timeline restyled; `StatTile` on `KpiValue`; shared `focusRing` everywhere; a Foundations story; `TabItem.href`; `formatCompactAgo`; a flat `toolCardShell`. The Storybook a11y run passes (0 new violations).
- `formatAgo` is now a deprecated alias, still used by `SystemRail` and `WallView`. Switch them to `formatCompactAgo` and delete the alias (wave 2).
- `porcelain-visual-rules` still does not catch class strings in variables whose names do not match its pattern (the reason `toolCardShell` slipped through). Wave 2, with the lint rule gaps.
- Needs a visual check:
  - the Foundations page in both themes;
  - focus rings: the shared ring uses `ring-offset-2`, where some controls previously had 0 or 1;
  - keyboard Enter on clickable DataTable rows;
  - the Stepper;
  - `StatTile` grids (values are now mono `text-xl` with a glyph) in the healthcheck, stream and satellite frontends;
  - Skeleton on `bg-card`;
  - the AI tool cards.

### System hub (9cb4e9c5c)
- Resolved:
  - an Automations tab (a filler of the existing `automation.listRunsForSystem`);
  - a shared empty-state call to action (Checks and SLOs);
  - the group crumb;
  - `?kind=` focus;
  - the triage `SituationStatusSource` (catalog-backend calls triage as the caller; it falls back to contributors when denied, failing or with no group);
  - a situation summary in the Assistant context.
- The group crumb links to the Groups page, because there is no per-group Systems filter. A system with several groups shows the first by sort order. The inserted crumb sits before the last crumb, so on deeper routes it would appear just before the current page.
- The Automations tab "View all" link points at the unfiltered automations list.
- Dependencies has no empty-state call to action.
- `PageContextController.setInsertedCrumbs` is new and required (BREAKING for custom controllers).
- Each hub situation read now makes one more triage call (bounded by triage's 15 s cache).
- Needs a visual check: the empty states, the group crumb, the `?kind=maintenance` focus, and the Automations tab.

### Shell (8710ae664)
- Resolved:
  - the health glyph on Starred and Recent systems (`NavItemDecoratorSlot`, one bulk read through `siblingIds`);
  - Recent in the palette (new `PaletteResultsSlot`);
  - Starred drag reordering (dnd-kit, keyboard);
  - the right panel as a sheet on narrow screens;
  - the Assistant toggle gated on `aiAccess.chatUse`;
  - read-checked Recent and Starred names;
  - duplicate back links removed.
- `NavItemDecoratorContext.siblingIds` is required (BREAKING).
- Starred and Recent now return only types whose resolver sets `readAccessRuleId` (system, dashboard, incident, maintenance). Add it to any new starrable type.
- On mobile, `useIsMobile()` starts false, so the docked panel can paint for one frame before the sheet.
- "Back to automation" on the runs page stays, because e2e clicks it.
- Needs a visual check: the drag handle and keyboard flow, the sheet height, the palette's Recent group, the sidebar glyphs, and the pages that lost their back links.

## Triage follow-ups (wall links, sweep, System health)

Done: the dashboards System health section reads `triage.getIssues` once; incident issues and wall tiles carry `INC-<n>`; check `since` comes from one bulk run-history query; expired acks/snoozes are swept every 15 minutes and removed with a deleted system; wall links re-validate the creator at read time and rate-limit `unavailable` answers per client (Postgres table); triage is in the SDK manifest; log/metric/trace triage sources have tests; the wall-link system picker searches and pages.

Not done or at risk:

- `SystemSignalsSlot` is marked `@deprecated` (catalog-common) and documented as such; its fillers stay because the slot is a published extension point third-party plugins may fill. Remove both in a later minor.
- The creator re-validation costs one `auth.enrichUserPrincipal` call per creator per 60 s (cached on the shared cache). A creator whose access is lowered keeps the old view for up to 60 s.
- The per-client `unavailable` limit trusts `resolveClientIp` with the platform's trusted-proxy hop setting. Behind an unconfigured proxy all clients share one address and one bucket.
- The dashboard System health section shows the empty state when triage cannot say how many systems are in scope and no system has a problem.
- The failing-since query looks back 30 days only; a check failing for longer shows the 30-day mark.
- Needs a visual browser check: the System health cards (reference in the label), the wall-link picker dialog (search, paging, chips), wall tiles with an incident reference.
- e2e specs were not run. `dashboard.empty.spec.ts` only matches the "System health" heading, which is unchanged.

### Wave 1 merge verification (coordinator)
- All 8 branches are merged. Full checks pass: unit tests 13503 + 704, 0 fail; frontend build OK.
- IT tests against Postgres 16 pass: navigation stores, catalog entity service, healthcheck bulk reads, logstream storage and service. The healthcheck schedule reconciler IT tests need a real Redis and were not run.
- Wave 2 candidates:
  - delete `StatusIconChip` and the `formatAgo` alias;
  - widen the lint rule (variable class strings, uppercase/mono eyebrows, emoji, large radii, primary fills, hex in TS strings);
  - work down the a11y baseline (57 stories);
  - remove the dead `SystemSignalsSlot` fillers;
  - router-level tests for secrets and PATs;
  - live-update signals for SLO, anomaly, status pages, automation runs and GitOps;
  - fix the `check:docs-ui-paths` parser;
  - the scaffold should include `@checkstack/eslint-plugin`;
  - a browser click-through of the whole app.

### Wave 1 browser check (coordinator)
- Found and fixed (dc4bc4bad): the shell crashed on first load with React #310 ("Rendered more hooks than during the previous render"). The shell agent's new panel components call `useRouteAccess`, but the shell mounts while the AccessApi is still the hook-free stub, which the auth plugin then replaces. The fix keys those components on the AccessApi instance, with a regression test. Unit tests, typecheck and the build could not catch this; the screenshot pipeline did. Any new shell-level component that calls AccessApi hooks needs the same key.
- Clicked through: login, Home, Systems, Monitors, Health checks, SLOs, Anomalies, Incidents, Maintenance, Explore, Automations, Settings, the system page (the group crumb works), and the Assistant panel. No error screens.
- Open: the login page breadcrumb shows the raw route id `auth.login`. Exempt (`auth-flow`/`public`) routes should render no breadcrumb.
- README screenshots re-captured with wave 1 in place.

## Follow-up wave 2

### Shell and guards (db09560fe)
- Resolved:
  - exempt routes render no breadcrumb, and unlabeled routes are dropped from the trail (with a dev warning);
  - `check:docs-ui-paths` now uses the real route exports (mounts applied), accepts legacy paths, and validates bold breadcrumb phrases against the IA tree (strict);
  - the scaffold adds `@checkstack/eslint-plugin`;
  - the `navigation.spec.ts` user-menu test now asserts the real dialog and its items.
- The scaffold pins `@checkstack/eslint-plugin@^0.1.0`, which is unpublished until this release ships. A freshly scaffolded workspace cannot `bun install` until then.
- "A legacy URL shows Not found while plugins load" could not be reproduced in the code. One possible case remains: a URL for a plugin installed after startup. Needs a browser check.

### E2E (9f00bedf3)
- The full suite is green locally on c3410d122: 215 passed, 0 failed, 0 flaky. Only specs changed (strict-mode duplicates and sentence-case labels); no product bugs were found.
- The e2e agent ran on c3410d122, before the db09560fe shell merge. The `navigation.spec.ts` user-menu changes have not been run; CI runs them.
- `/settings/satellites` shows "Create satellite" twice when empty (header action and empty-state call to action). Decide whether the header action should hide while the list is empty.
- Running e2e locally needs `core/frontend/dist`, `docs/dist` and `bun run build:public-remotes` first; CI builds them in `e2e_build`.

### UI cleanup and a11y baseline (8826ad984)
- `StatusIconChip` and `formatAgo` are removed. `StatusTone` moved to its own file and is still exported (about 10 plugins use it).
- The axe baseline went from 57 to 54 entries. `AccessDenied` is a flat card now. The runner waits for animations to finish, which cleared 15 entries that were measured mid-fade. No token values changed.
- Remaining baseline items (structural; wave 3):
  - 32 `button-name` (icon-only buttons);
  - 4 `label` and 4 `label-content-name-mismatch` (template input toggle, variable picker);
  - 4 `nested-interactive`, 4 `target-size`, 4 `aria-valid-attr-value`, 2 `aria-input-field-name`, 2 `aria-required-parent`, 2 `scrollable-region-focusable`, 2 `image-alt`;
  - 2 `color-contrast` in the Monaco shell theme (needs a custom Monaco theme).

### Backend gaps (511c6b5ba..b975eb0eb)
- Resolved:
  - live hub and triage signals for SLO, anomaly, status pages (`statusPageHooks.systemReferencesChanged`), automation runs (`automationHooks.runChanged`) and GitOps syncs (`gitopsHooks.syncEventRecorded`), adapted in catalog;
  - automation maintenance writes now fire the situation signal;
  - indexed `references_secrets` columns with new migrations (healthcheck 0024, automation 0013, telemetry 0003; checked on Postgres 16);
  - router-level tests for secrets (33) and PATs (19);
  - secret reference names in the health-check change log.
- `gitops.getSecretUsage` is deliberately not delegated: delegating would change the contract of an endpoint that is being retired.
- `SystemSignalsSlot` is only deprecated, because it is a published third-party extension point. Remove it in a later release.
- Risks:
  - Automation `running` transitions emit hooks, which may be noisy on busy instances.
  - `references_secrets` is a loose superset, not measured at scale.
  - Status page removals signal only when the "before" index is warm.
- Needs a browser check: live refresh of the system page and Home after those changes, and secret rows in the change log.

## Follow-up wave 3

### Widened Porcelain lint rule (e40121964)
- The rule now catches:
  - class strings in any string literal (a utility-token heuristic);
  - uppercase and mono eyebrows;
  - emoji;
  - `rounded-xl` and larger;
  - tinted `bg-primary/<n>`;
  - hex colours in plain strings (`allowHardcodedColors` for the token files and the Monaco theme).
- It found 132 violations, all fixed in 17 packages.
- Limits: classes concatenated at runtime and eyebrows split across components are not seen. A one-word hyphenated string such as `"rounded-full"` is flagged anywhere.
- Visible changes to check:
  - neutral selected states (time controls, panel editor, widget picker, pattern chips, Slider track);
  - SLO achievement badges with lucide icons and sentence-case names ("Iron uptime"), and "Recent milestones";
  - the status page hero at `rounded-lg`;
  - the upcoming-maintenance panel without its shadow;
  - the `TerminalFeed` warning glyph `!`.

### Storybook a11y baseline cleared (7652da403)
- The baseline went from 54 to 0. All 570 stories pass axe, re-run by the coordinator on the merged tree.
- Fixes: names on comboboxes and icon buttons, `Toggle` `id`, no nested interactive elements (`TraceWaterfall`, `ColorPicker`), `Tabs` `aria-controls` only once the panel exists, `Slider` thumb labels, focusable multiline `CopyableValue`, `alt=""` default on markdown images, and Checkstack Monaco themes (the shell attribute colour now meets 7.4:1).
- Needs a visual check: `Tabs` `aria-controls` is set through DOM mutation in an effect; the `TraceWaterfall` row with its 24px chevron; the secret-field eye toggle position; the CodeEditor may flash the built-in theme on first paint.

### Wave 3 merge verification (coordinator)
- On the merged tree all checks pass: unit tests 13662 + 708, 0 fail; frontend build OK; Storybook 570/570 clean. The screenshot pipeline captured 34/34 screens (the app boots and renders after waves 2 and 3), and the README screenshots are re-captured.

## Still open after waves 1-3 (needs a decision or is out of scope)
- Decisions:
  - (done in wave 4: shown as "Informational", neutral) incident `minor` maps to neutral or degraded;
  - (done in wave 4: shown once) should "Create satellite" show twice on an empty list;
  - (done in wave 4) should Home preferences be stored per user on the server (today they are per browser);
  - (done in follow-up wave 4) dashboard wall links and the wall-link environment picker;
  - (done in wave 4) Signals "Alert when this pattern appears" (needs an alert-creation flow);
  - per-kind counts for Signals tabs.
- A visual review of everything marked "needs a visual check" above, in light and dark, rail and docked, mobile and kiosk.
- Release mechanics: the final `main` merge; the scaffold depends on `@checkstack/eslint-plugin@^0.1.0`, which is published by this release.
- Older items not addressed: P5e notification split contracts; the satellite -> healthcheck back-edge; layering inversion M13; light-mode status colours.

## Follow-up wave 4: dashboard wall links and the environment picker

Done:
- Dashboard wall links. Triage owns `triageWallViewExtensionPoint` (a provider per wall-link view); the dashboards plugin registers the `dashboard` provider and owns `dashboardSnapshotExtensionPoint` (a snapshot reader per data source). Panels resolve as the link's creator, re-validated on every read, bounded, cached 30 s on the shared cache. Health status, health metrics, SLO objectives and metric streams have readers.
- The create dialog chooses Home or a dashboard (`WallLinkViewSlot`) and shows an environment picker for Home links (`WallLinkEnvironmentPickerSlot`, filled by the catalog).
- Docs: user guide `guides/wall-links`, developer page `backend/dashboard-wall-snapshots`.

Not done / risks:
- No snapshot reader for logs and traces panels (they would need summary-only readers: raw log lines and attributes must not go to an anonymous page) and there is no incidents data source. They render the "Not available on wall screens" tile, as do all widget panels (including `dashboard.system-health`).
- A cache hit skips the reader's own `gate` for up to 30 s, and a team-grant change that leaves the creator's rules, teams and roles unchanged is not in the cache fingerprint, so such a change shows within 30 s.
- Revoke-on-lost-access depends on the access-check liveness probe: if the probe fails during an outage the link stays (answering `unavailable`) instead of being revoked.
- `createWallLink` stays `ai.exclude` for both views (a link is an anonymous credential and the token is shown once), so agents list and revoke dashboard links but do not create them.
- Needs a browser check: the create dialog (view switch, dashboard picker, environment picker), a dashboard wall on a TV-sized screen (grid, tile sizes, dark theme, the "not available" tiles), the paused/updated line.
- The wall dashboard grid is a plain CSS grid (24 columns, 30 px rows), not react-grid-layout, so very tall widget panels do not auto-size.

## Follow-up wave 4: the other maintainer decisions

### Minor incidents as "Informational", single create CTA (03e90c75c)
- The stored value stays `minor` (DB, API, MCP, GitOps); only the label changes via `incidentSeverityLabel` in `incident-common`. The status-page DTO gains an optional `severityLabel` (status-page-frontend cannot import incident-common); a cached payload without it falls back to the raw word.
- `SettingsPageLayout` gains `emptyStateOwnsActions`; satellites, announcements and provider connections show one create button on an empty list. Telemetry and stream lists already did this with ad-hoc ternaries and were left as they are.

### Home preferences per user (ed129e297)
- `triage.getHomePreferences` / `setHomePreferences`, table `triage_home_preferences` (migration 0003), one-time import of the old localStorage keys, badge and favicon follow the saved scope.
- Risks: the shell now depends on `@checkstack/triage-common`; a change on another device shows after the 60 s cache window; `?view=` / `?scope=` links do not save.

### Alert when a log pattern appears (9a4939cb9)
- An alert is a health check (`logstream.logstream` strategy + `logstream.pattern-occurrence` collector), created with `validateConfiguration` (dry run) then `createAndAssign`.
- Not done / risks: the preview is a summary card in the dialog, not the AI proposal card, and skips the extra assertion validation `healthcheck.propose` does (the assertion is fixed and unit-tested); the entry gate is coarse (a creator with no manageable system sees the bell, the dialog then explains); existing alerts are found by filtering readable checks in the browser; nothing prevents a duplicate alert; no component test for the dialog.

### Secrets page to the mockup (f88a64d9a, f39c6a1cc)
- Storage is a one-line status strip with a "Change storage" drawer; filter chips show counts; "Used by GitOps providers" chip appears when relevant; mockup columns and footnote.
- Not done: Name is not a link (no secret detail page); no fixed "Not rotated in 90 days" chip (the policy-based "Due or overdue" stays); Used-by chips still read "2 checks"; users without the admin storage gate do not see the strip at all.

### One status per system (09be8ef8a)
- `resolveSystemStatus` / `resolveEnvironmentStatus` in `triage-common`: a system's status is the worst of triage's issue verdict and measured check health; minor incidents are neutral; no checks and no issues is "No data". Systems list (status + worst-first), header, environment subline and wall use it.
- Not done / risks: the Signals-column `SystemHealthBadge` still reports checks only; the Systems list queries triage with the global environment while the health filler ignores environment, so they can differ in a scoped view.

### System hub Overview to the mockup (da3ec7d82)
- Status box with a status top rule and a two-column fact grid; per-check 96-tick heartbeat strips with uptime and a time axis (new `healthcheck.getSystemCheckHeartbeats`, maintenance hatching); SLO cards (large value, ruler, note); `StatusRow` in `@checkstack/ui` for the rail.
- Not done / risks: "Depends on" meta has no duration (needs an upstream slice on `getSystemSituation`); the banner says "locations", not "regions"; no integration test for `getSystemCheckHeartbeats`; maintenance hatching needs `maintenance.read`.

### Wave 4 merge verification and visual review (coordinator)
- Found and fixed during the browser review: Home sometimes opened on the Dashboard view with no switch, because the plugin registry mutated slot extension arrays in place and `HomeRoute` memoized on identity (8cdfe08cb, the registry now replaces the array). Check names in the heartbeat card were truncated (column widened).
- Merge interaction: the hub agent's `foldSystemWideStatus` and the status agent's scoped environment statuses both raise environments; a test fixture claiming a degraded owner with only a neutral issue was made consistent.
- Seen in the browser (light): Home triage with the view switch and saved view (survives cleared localStorage); Systems list worst-first with Down rows; system page Overview against R3System; "Informational" on the incidents list; one "Create satellite"; Secrets against R3Settings; the wall-link dialog with the view switch and environment picker.
- Found in the review, handed to a polish agent: the wall-link dialog clears the name when switching view, shows "Pick a dashboard." before interaction, and has no hint when no dashboards exist; the seed has no dashboard, so the dashboard wall was not seen rendering.
- Not seen in a browser: the log-pattern alert dialog (the seed has no log streams), the dark variant of the new system page, low-power mode, mobile.
- Remaining gaps against the mockups: Home has no top strip (follow-up / upcoming maintenance / on-call) and no owner team on the row headers; Secrets name links; Signals could not be compared (no streams in the seed).
- Later in wave 4: the wall-link dialog polish (kept fields, deferred validation, empty-dashboards hint, copy, a seeded "Production overview" dashboard and dashboard wall link) and a fix for a click swallowed by layout shift in that dialog (the Name error now reserves its line; `DialogContent` gained `anchor="top"`). Two e2e specs were fixed (announcements live on the Dashboard Home view; the sidebar expand helper raced the shell). Final verification: all checks, unit tests 13831 + 710 with 0 fail, Storybook 578/578 clean, e2e 215 (213 on the full run plus the two fixed specs re-run green), screenshots 36/36 including the new `wall-dashboard` and `wall-link-create-dashboard`.
- Still open from the final screenshots:
  - the system page rail ("Depends on", "Affected downstream") and the dashboard "Health status" panel read check-only health, so a system that is Down from an incident shows "no data" or "Up" there; they should use `resolveSystemStatus` like the list and header;
  - the "Down for" value renders "6  s" with a wide gap, and the wall clock "04:21  PM" likewise;
  - the reserved Name error line in the wall-link dialog leaves a visible gap; no Storybook story or docs for the new `anchor` prop.

## Follow-up wave 5: every remaining decision (all items closed)
Decisions taken by the maintainer: Signals badge shows the full status; grey states stay neutral; "Satellites"; "Locations"; real Signals tab counts in range; streams get an environment; Secrets detail page and named Used-by chips; summary readers for log/trace wall panels; old screenshots added to the capture list; SystemSignalsSlot and the adapter removed; all four older items done; an org default-environment setting; `*-text` status colour variants; automatic online index builds (no manual migration step).
- Status everywhere: system page rail, "Depends on"/"Affected downstream", dashboard health panel, Signals badge and the wall use `resolveSystemStatus`; wall readers are creator-bound.
- Spacing: `tightenSpaces`/`THIN_SPACE` for durations and clock times; the wall-link Name error no longer leaves a gap; `anchor` documented with a story.
- Home strip: follow-ups, on-call, environment, upcoming maintenance, ack recovery (seed `home-strip.ts`, screenshot `home-triage`, now the README hero).
- Contrast: `border-strong` darkened, `*-text` status variants for light mode, `themes.contrast.test.ts`.
- Secrets: detail page, named Used-by chips, SPA links. Wording: sentence case UI and backend, display-name guard. Signals: stream environment with validation, real counts, cleanup hook, management columns.
- Housekeeping: 19 more screenshots; SystemSignalsSlot removed; MCP instructions under 3000 characters; org default environment (Systems > Environments, honoured by the kiosk).
- Wall: summary readers for log/trace panels, widget readers, layout scaling. System page: duration, automations filter (system name carried in the link so automation-frontend no longer reads catalog), empty state, group crumb. Log alerts: duplicate guard on create and update under an advisory lock, RLAC tests.
- Dependency direction: satellite bridge, M13 inverted, notification split, `check:dependency-direction` in CI with no allowlist.
- Migrations: `runPluginMigrations` builds new indexes on existing tables `CONCURRENTLY` before the drizzle transaction, recovers invalid leftovers, falls back to the transactional build, and serialises pods with a polled advisory lock (IT-tested on 600k rows and three concurrent pods). The manual 0023 procedure is gone from `upgrading.md`.
- Not done / risks: none open. Known limits, documented: an index needing a column added earlier in the same pending batch is built transactionally (with a warning); pods wait on the migration lock while a large online build runs.

## Follow-up wave 6: the 1.0.0 API sweep and release
Maintainer decisions: per-plugin contract versions; the REST API follows the same versioning automatically; every package to its next major (0.x -> 1.0.0; the 16 packages already past 1.0, e.g. `@checkstack/ui` 1.36 -> 2.0.0, cannot go back to 1.0.0); `@checkstack/release` (platform version) 0.149 -> 1.0.0.
- Versioning: `apiVersion` on plugin metadata (default 1) is all a plugin declares; `/api/<plugin>/v<N>/...` and `/rest/<plugin>/v<N>/...` are served for every registered version, the unversioned paths are a permanent v1 alias, unknown versions 404 with the available list; OpenAPI, SDK, api-docs and AI tools follow; `meta.deprecated` surfaces everywhere; `check:api-stability` + `api-snapshots/` (CI compares with `--base origin/main`). WebSockets and plugin HTTP handlers (OAuth callbacks) are deliberately unversioned. Policy page `api-versioning.md`, rule `.claude/rules/api-stability.md`, post-1.0 changeset rule (break = major).
- Sweeps (each with a precise `BREAKING CHANGES:` list in `w6-api-<area>.md`): catalog area (list* renames, bounds), monitoring (configurationId/startDate renames, dead procedures, GitOps duplicate guard, bounded ids, paginated `listIncidents`/`listMaintenances`, bounded and described strategy/collector configs), telemetry (bounds, environmentId wording, otlp-wire re-export removed), platform services (renames to `{ id }`, GitOps secret proxies removed, paginated provenance, `updateConnection` validation and error mapping, notification `id`), providers (bounded and described config schemas, Redis password as a secret, Teams tenant id validated), plugin-author packages (dead exports removed, `exports` maps, `createMockRpcContext` moved to `backend-api/test-utils`, scaffold on the 1.0 APIs).
- Upgrade safety: stored configs over a new bound still load with one warning (`parseStoredConfig`); writes stay strict.
- Changesets: audited against `origin/main` (13 corrected, 17 false breaks removed, two missing audit changesets), one heading format; "Upgrading to 1.0" page; release changeset `release-1-0-0.md`. Found and fixed: a changeset naming the deleted `infrastructure-*` packages made `changeset status` (and so the release) fail.
- Consolidation part 2 (in progress at time of writing): one id schema, StatusPill legacy tones migrated, upgrade page completed, API snapshots regenerated as the 1.0 baseline.

## Final verification before 1.0 (all items closed)

Run on the merged branch after waves 5 and 6. Everything below is fixed and committed; no open items.

- **Versioned RPC broke every POST in Chrome** (`ERR_ALPN_NEGOTIATION_FAILED`): re-addressing a request to `/api/<plugin>/v1/...` streamed the body. `versionRequest` now buffers it; unit-tested.
- **Paged incident and maintenance lists dropped finished rows**: the by-ids page read used the default filter, so "Show resolved" stayed empty and resolved incidents could not be mentioned. Fixed in both backends with tests.
- **Stale e2e specs** updated to intended 1.0 behaviour: dependency empty-state link, exact "Satellites" heading, versioned anomaly URL, two create-team races, one strict-mode locator.
- **Visual**: duplicate "Satellites" heading (section is now "Registered satellites"); wide gaps in mono values ("9 s", wall clock) fixed with the new `TightText`; Home tasks strip no longer shows a grey empty slot.
- **Mobile (375 px)**: top bar overflowed by the environment picker label; system Overview, automation editor and status-page builder grids could exceed the screen. All fixed; every main list, system tab and detail page measured with no page-level overflow.
- **Results**: unit 14,969 + 721 pass, e2e 216 pass, screenshots 56/56, Storybook 596/596, typecheck, lint, `check:ia`, `check:api-stability`, `generate:sdk:check`, `generate:docs-index:check` all green.
- Consolidation part 2 (single id schema) is done.

## Usage reporting and guest access (December 2026)

Opt-in usage reporting (levels off/basic/usage/errors, consent on first admin login, ingest Worker at usage.checkstack.dev) and opt-in guest access through the Anonymous role.

Open items reported by the subagents:
- **Ingest Worker deployed (2026-12-10).** D1 `checkstack-usage` created and migrated, Worker live on `usage.checkstack.dev` with the daily 06:00 UTC cron; `/v1/stats`, `/`, the 400/415/404 paths and TLS checked live. Still to do by the maintainer for CI deploys: the scoped API token as `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and the `usage-ingest` GitHub environment; optionally the WAF rate-limit rule from the README.
- **Ingest scale.** `/v1/stats` and `/` parse every report of the last 30 days per uncached request; move to `daily_stats` or the Cache API before volume grows. Anonymous, unauthenticated reports can fake 5 installations to surface a made-up key (bounded by top-25 and key regexes).
- **Pinned versions.** `wrangler` 4.171.0 and `@cloudflare/workers-types` 5.20261203.1 (minimum-release-age blocked newer).
- **Deploy workflow test step** runs `bun test --timeout 30000 core/usage-ingest/` because `bun run test <path>` ignored the path filter.
- **Frontend not browser-tested by the agent**: consent dialog (incl. lazy Monaco preview), settings page and About line verified by typecheck/lint/unit tests only.
- **Home page views are not counted** (route id `home` fails `ROUTE_ID_PATTERN`).
- **Flushes** are normal requests (not `sendBeacon`), dropped on failure; each flush invalidates the plugin's queries (refetches `getStatus`). Error fingerprints are skipped where `crypto.subtle` is missing (plain HTTP, non-localhost).
- **Guest access**: signed-in path verified by unit tests, not in the browser after the change.
- **Usage reporting review fixes, not done**: no flush on SIGTERM (the plugin API has no graceful-shutdown hook; `registerCleanup` only runs on deregistration); the per-day key caps are soft across pods and the Postgres store has no direct cap test; overflow is dropped without a `dropped` counter.
