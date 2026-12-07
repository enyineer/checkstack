# Porcelain redesign: implementation plan

This plan turns the Porcelain design (Claude Design canvas, round 3) and the navigation research ([`research/navigation-research-report.md`](research/navigation-research-report.md)) into work on the Checkstack codebase. It covers the new information architecture (IA), the visual language, the app shell, every area page, Settings, and how the change is delivered: rollout, guards, tests, docs, AI parity and changesets.

The detailed work lives in six section files under [`sections/`](sections/). This file is the binding layer on top of them:
- the decisions that settle where sections disagreed, and the maintainer's answers (section 2);
- the merged phase order (section 4);
- the cross-cutting rules every PR must follow (section 5);
- the BREAKING list and follow-ups (sections 7 and 8).

Every `path:line` claim in the sections was written against `main` at `520fc9c69`. The key ones were spot-checked (section 9).

## 1. Goal and target

**Goal.** Make Checkstack easier to find your way around and to understand, and give it a distinctive look of its own instead of the generic violet-and-aurora AI theme. One IA and one design language apply across all 26 frontend packages, and every surface keeps AI parity.

### Target IA

**Sidebar.** Labelled entries, never icon-only:
- **Starred / Recent**
- **Home**: triage, grouped by system; scope switch Starred / My teams / All
- **Systems**
- **Monitors**: Health checks, SLOs, Anomalies
- **Incidents**: Incidents, Maintenance, Status pages
- **Explore**: Dashboards, Signals (Logs / Metrics / Traces tabs)
- **Automations**
- **Settings**, at the bottom, with three groups: Personal, Organization, Platform. Settings is searchable.

**Top bar.** The same on every app page: ⌘K search, freshness marker, environment picker, time range, Assistant, notifications bell, account menu. The time range is hidden on Home and Settings.

**System page.** This is the hub. It shows:
- an outage banner with a primary action that changes with the system's state;
- one row of tabs contributed by plugins;
- a right rail: owner and on-call, upstream, downstream, recent changes.

**Wall screen.** Add `?kiosk` to Home or a dashboard.

**Every route** declares its IA parent. Breadcrumbs, sidebar and palette locations are derived from those declarations, and every old URL redirects permanently.

### Visual language

Porcelain uses Atkinson Hyperlegible Next and Mono, tabular figures with a slashed zero, and warm neutrals. Cobalt is used only for links, focus and selection. Status uses the square glyph family:

| Status | Glyph |
|---|---|
| up | filled square |
| degraded | half-filled square |
| down | diamond |
| maintenance | hatched square |
| no data | dashed outline |
| paused | two bars |

Other rules:
- Heartbeat strips encode status as tick height.
- SLO scales are graduated rulers.
- Borders, not shadows. Radius is 4 / 6 / 0.
- One filled ink button per view.
- No gradients, glow, blur, aurora or violet.

Final token values are in section 3.

## 2. Binding decisions

Decisions settled between the sections (D) and by the maintainer (M, 2026-12-07). Where a section file disagrees, this table wins.

### Delivery

| # | Decision |
|---|---|
| M1 | **Switch outright, no user-facing toggle.** There is no classic/porcelain preference, no `?ui=` override and no `data-ui` token scope: tokens change globally. 06 P2 (shell switch), P7 (default flip) and P8 (classic removal) are dropped as phases, and the classic layout is deleted inside the redesign work, not later. |
| M2 | **Long-lived branch `redesign/porcelain`.** Every redesign PR targets this branch; `main` is merged into it at least weekly; one merge to `main` ships the switch release. Each PR into the branch still meets every rule in section 5 (tests, docs, changesets, AI parity), so the final merge is a merge, not a review. Changesets accumulate on the branch and release together. |
| M3 | **`@checkstack/ui` 2.0.0** in the switch release: the one deliberate major. Every other package bumps minor with BREAKING notes (beta rule). |
| M4 | **No tree test.** IA labels freeze from the research and mockups. Validation moves to after launch: findability telemetry (M22). 06 P0 is dropped. |

### URLs and IA

| # | Decision |
|---|---|
| D1 | **Flat object nouns**: `/systems`, `/systems/:systemId/:tab?`, `/health-checks`, `/slos`, `/anomalies`, `/incidents`, `/maintenance`, `/status-pages`, `/dashboards`, `/signals/:kind?`, `/automations`, `/assistant`, `/settings/<page>`. Public and auth-flow URLs stay. Routes are remounted via `createRoutes(..., { mount })`, so route ids and `resolveRoute` callers do not change. Old -> new table: `02-shell-navigation.md` section 2.14 (with the D12 change). Every old URL redirects permanently. |
| D1a | **Collision rules.** Plugin ids are unique, so a plugin's default mount `/${pluginId}` cannot collide. Only core plugins listed in a reserved table `RESERVED_MOUNTS` in `core/common/src/ia.ts` (noun -> owning plugin id) may mount at a flat noun; any other `mount` value is rejected. The registry throws at boot on two routes resolving to the same path, and `check:ia` fails CI on `duplicate-path`, `legacy-shadows-canonical` and an unlisted mount. Third-party plugins therefore keep prefixed URLs, collision-free by construction. |
| D2 | **Settings URLs** are `/settings/<page>`, with no group in the path. The group is data in 05's settings descriptor. |
| D3 | **IA placement lives in `core/common/src/ia.ts`** (`IaNodes`, `IaPlacement`, `RESERVED_MOUNTS`) with `RouteSpec.ia` / `legacy` on `createRoutes` (02 T1), because backend links, AI and `check:ia` need it. |
| D4 | **Redirects**: `RouteSpec.legacy` for plain renames; `FrontendPlugin.redirects` when the target depends on the query string. |
| M5 | **Monitors and Explore get landing pages** (`/monitors`, `/explore`): child cards with problem counts. |
| M6 | **Recent is stored server-side per user** in `navigation-backend`, next to Starred. |
| M7 | **`.claude/rules/ia-placement.md`** is added in P3: a binding rule for the IA contract, reserved mounts and `check:ia`. |
| D12 | **Announcements live in Settings > Organization** (`/settings/announcements`). An announcement is one object whose main use is an admin broadcast (`displayMode` banner / dashboard), and a status-page widget republishes a public-safe subset. One management page avoids two editors for one list; the status-page builder's Announcements widget links to it ("Manage announcements"). |
| D13 | **Stream lists and telemetry sources** live in Settings > Organization > Telemetry. Explore holds Dashboards and the Signals explorer. |
| D14 | **Maintenance on the system page** is a filter in the Incidents tab, not a tab of its own. |
| D15 | **`/ai/chat` redirects to `/assistant`**, the full-page view of the panel conversation. |

### Contracts and data

| # | Decision |
|---|---|
| D6 | **User preferences**: `theme-common` `getUiPreferences` / `setUiPreferences` (`meta.ai` read / write) carrying `{ density: "comfortable" \| "compact", reduceMotion: boolean }`, server-persisted, one generated `theme-backend` migration. The FPS auto-probe is removed and "low power" is renamed **Reduce motion** (M14). Theme stays in `getTheme` / `setTheme`. |
| D7 | **Tokens**: `accent` stays the neutral hover token; cobalt is the new `link` token; `--primary` -> ink; `info` -> neutral. Status tokens split into graphic `--status-x` and text `--status-x-text` (section 3). Values are defined once in `core/ui/src/tokens/porcelain.ts`; the generated CSS and the contrast test both read it. |
| D8 | **Component names**: `StatusGlyph`, `StatusBadge` (new), `HeartbeatStrip`, `SloScale`, `SystemChip`, `FreshnessIndicator`, `KpiValue`, `CountPill`, `AppMark`, plus `useDocumentStatusIcon` and `useNow`. With M3 the old `StatusBadge` props break in 2.0.0 instead of being aliased. |
| D9 | **Style lint**: one rule set, `checkstack/porcelain-visual-rules`, published as the new package **`@checkstack/eslint-plugin`** (M21) so third-party plugins can use it. In the monorepo it is an error from the start; the repo-wide sweep (01 F7) must reach zero before the branch merges. |
| D10 | **Aggregates**: new platform plugin **`triage`** owns the cross-system issues contract (moved from `ai-backend`'s `systemSignalsExtensionPoint`). `triage.getIssues({ systemId? })` feeds Home, the system-page banner, nav badges and the favicon. `catalog-backend`'s `systemHubExtensionPoint` owns only per-system activity and situation extras. `catalog.getSystemSituation` reads the banner state from triage (domain -> platform). |
| D11 | **Shared reads**: `healthcheck.getBulkSystemHeartbeat` built once (04 K1). Assistant panel mount 02 T10, content 04 A2. Kiosk chrome 02 T12, `forcedTheme` 01, views 04 K2. |
| M8 | **Home scope switch is Starred / My teams / All.** "Mine" is dropped because teams often use shared inboxes instead of user contacts. Starred reuses the sidebar stars: `navigation-backend` contributes "starred systems" to triage's scope extension point, so there is one vocabulary and one store, and triage imports no navigation package. |
| M9 | **Acknowledge** is UI-only (no notification change), shared per system, and allowed only for users who can **manage** the system: `instanceAccess: { idParam: "systemId" }` on `catalog.system` manage. Snooze stays personal. |
| M10 | **On-call and My tasks v1 are lean**: the rail shows the owner team plus contacts labelled on-call; My tasks covers maintenance soon, stale incidents and failed automations. Schedules, paging integrations and incident action items are out of scope. |
| M11 | **Recent changes include both new histories**: the health-check configuration change log (03 T3a) and GitOps sync history (03 T6). |
| M12 | **Incidents get `INC-<n>`**: a per-instance sequence, a migration with backfill in creation order, shown in the UI, searchable in the palette and accepted by `incident.get`. |
| M13 | **Layering: invert over time.** The four platform frontends that import `catalog-common` stay for now, but redesign code adds no new platform -> domain import (the environment picker is a `TopBarScopeSlot` filler contributed by catalog; triage reads scope through its extension point). Removing the existing four imports is a follow-up track outside this plan. |
| M15 | **Status mapping**: a minor incident is neutral (no glyph); a log spike is degraded; metric `scrape_failing` is down; maintenance is maintenance. **No data drives the favicon.** `worstStatus` rank: down > degraded > nodata > maintenance > paused > up. |
| M16 | **Code font**: Atkinson Hyperlegible Mono everywhere, including Monaco and code blocks. |
| M17 | **Public status page and notification emails are restyled in the first wave** (01 F9 is mandatory, not optional). |
| M18 | **Secrets**: a new auth migration copies `gitops.secret.*` grants to `secrets.secret.*`. Secrets gain an **owner team** (they become team-scopable: `accessPair("secret", ...)` plus `resourceType(..., "secret")`, a write mode on every write procedure, a resolver registry entry and `manageCapability` on the page, per the RLAC checklist) and a per-secret **`rotateEveryDays`** with due / overdue status. For read-through backends (Vault), rotation state comes from Checkstack's own `rotatedAt` record, and the UI says so. |
| M19 | **Personal access tokens are built** (new 05 T15, section 4). |
| M20 | **Default environment**: per-user preference plus an org default, via a new `isDefault` flag on catalog environments (catalog migration, at most one default, enforced by a partial unique index). |
| D16 | **Health-check index for read-only users**: holders of `configuration.read` see names, strategy, state and systems with the configuration redacted. This fixes today's "Access denied" on the nav entry. |
| M21 | **Wall screens support anonymous token links** (new 04 K3, section 4). |
| M22 | **Tooling added**: Storybook test-runner plus axe in CI; `@checkstack/eslint-plugin` published (D9); findability telemetry (admin opt-in, aggregate only) as the post-launch validation that replaces the tree test. |

## 3. Final design tokens

The values are from the canvas and were contrast-checked. These are the authoritative values for `porcelain.ts`.

| Token | Light | Dark | Notes |
|---|---|---|---|
| ground | `#F3F3EF` | `#121416` | page |
| surface | `#FCFCFA` | `#1A1D20` | cards, panels, opaque (rule: opaque surfaces) |
| inset | `#ECECE6` | `#22262A` | wells, table headers |
| ink | `#17191C` | `#E8E9E6` | text, the one filled button |
| muted | `#575C64` | `#9EA3AB` | secondary text |
| border | `#DCDCD4` | `#2E3338` | decorative separators only |
| border-strong | `#B8B9B0` | `#464C53` | decorative emphasis only |
| **input** (new) | `#7D7F78` | `#7A8189` | form-control borders: 3.95 / 3.65 / 3.42 light, 4.3 / 3.87 dark (WCAG 1.4.11 needs 3:1) |
| link (cobalt) | `#24409E` | `#93A6F2` | links, focus ring, selection |
| up | `#1E7A55` | `#44C08A` | glyph fill |
| **up-text** | `#1B7050` | `#44C08A` | 5.87 / 5.42 / 5.09 on surface / ground / inset |
| degraded | `#B56A00` | `#E6A73E` | glyph fill |
| **degraded-text** | `#9A5A00` | `#E6A73E` | 5.33 / 4.92 / 4.62 |
| down | `#C42A1C` | `#FF6F61` | |
| maintenance | `#7A7F87` | `#8A9099` | glyph fill |
| **maintenance-text** | `#666B73` | `#8A9099` | 5.22 / 4.82 / 4.52 |

01 proposed `#85877F` for the light input border. It is replaced by `#7D7F78`, because `#85877F` reaches only 3.07:1 on inset. The contrast unit test (06 P6) asserts every text / surface and input / surface pair at these thresholds.

## 4. Phases (merged order)

All phases land on `redesign/porcelain` (M2). Effort: S is under 1 day, M is 1-3 days, L is 3-8 days. Task ids point into the section files; tasks marked **new** are defined here.

```text
P1 Foundation ─ 01 F1-F3, F5, F6 ─────┐
P3 IA data ─ 02 T1-T3, T6, T7 ─────────┼─> P4 Porcelain chrome ─> P5a..P5h areas (parallel) ─> P9 merge to main (switch release)
P6 Guards ─ from day one ──────────────┘
Docs, AI parity and changesets ship inside every PR
```

| Phase | Contents | Section tasks | Depends on |
|---|---|---|---|
| **P0** Branch | Create `redesign/porcelain`, CI runs on PRs into it, weekly `main` merge owner named | **new** | - |
| **P1** Foundation | Global tokens and preset (no scope, M1), fonts (Atkinson Next and Mono, also in Monaco, M16), aurora removal, `StatusKind` / `worstStatus` with the M15 rank and per-domain mappers, new UI primitives with stories | 01 F1, F2, F3, F5, F6 | P0 |
| **P2** Preferences | `getUiPreferences` / `setUiPreferences` (D6), `theme-backend` migration, FPS probe removed, Reduce motion | 01 F4 (backend part) | P0 |
| **P3** IA as data | `ia.ts` with `RESERVED_MOUNTS` (D1a), `RouteSpec`, `mount`, registry `getIaTree` / `getRedirects`, `check:ia`, every `*-common` route file and `*-frontend` registration migrated, `.claude/rules/ia-placement.md` (M7); route gating bugs fixed (D16 and 02's list) | 02 T1, T2, T3, T6, T7 | P0 |
| **P4** Chrome | Classic layout replaced in place; `ShellHeadlessSlot` for headless fillers; sidebar (docked and 88px labelled rail), top bar, `useGlobalScope` (`env`, `from`, `to`, `refresh`; time grammar moved to `common`), freshness, breadcrumbs, account menu, bell, palette page index, `navigation-*` plugin (Starred, Recent, default environment with org default M20), kiosk chrome, app mark and favicon (fallback until triage exists) | 02 T4, T5, T9 (shell part), T11, T12; 01 F8 | P1, P2, P3 |
| **P5a** Home | `triage` plugin; aggregation, shared cache and change signal; `triage.getIssues` (replaces `system.issues`, keeps the AI name); 6 contributors migrated plus 4 new; scope providers: catalog (My teams via auth `listObjectsForTeams`) and navigation (Starred, M8); acknowledge (managers, M9) and personal snooze; lean My tasks (M10); Home page | 04 H1-H7 | P4 |
| **P5b** System hub | `SystemTabsSlot`, `systemHubExtensionPoint`, contributors, config change log and GitOps sync history (M11), `INC-<n>` (M12), status-page reverse lookup, automation runs per system, hub page, Systems table and drawer, `/catalog/config` merged | 03 T1-T14 (banner via D10) | P4, P5a H4 (until then the banner uses `getBulkSystemHealthStatus`) |
| **P5c** Monitors and Incidents | Monitors and Explore landing pages (M5); health-check index with tabs and redacted read view (D16); SLO merge; Anomalies page; incident and maintenance indexes (`/config` pages merged); status pages | 04 M1-M3, I1, I2 (without the announcements tab); 02 T8 | P4 |
| **P5d** Explore | `SignalsExplorerTabSlot`, explorer shell, stream fillers, multi-stream reads (check the logstream `(stream_id, ts desc)` index first), dashboards ad-hoc query route | 04 E1-E4 | P4 |
| **P5e** Settings | Descriptor model, settings shell, RLAC guard for settings, palette discovery, every settings page including Announcements (D12), secret-usage API, Secrets page with owner team and rotation plus the grant migration (M18), GitOps secret tab retired, notifications split | 05 T1-T14 | P4 |
| **P5e+** Personal access tokens | **new 05 T15** (L): `auth-backend` table `personal_access_token` (hashed secret, name, prefix, `expiresAt`, `lastUsedAt`, `revokedAt`); a token acts as its user with that user's own permissions, never more; accepted on the API and MCP endpoints; create / list / revoke procedures; `createPersonalAccessToken` is `meta.ai: { exclude }` (an agent must never mint credentials), list and revoke get `meta.ai`; Settings > Personal > API tokens page; audit events; tests for expiry, revocation and "cannot exceed owner"; security docs page | **new** | P5e T5 |
| **P5f** Automations and Assistant | Global runs page, templates tab, skills and memories under Automations, Assistant panel content plus `pageContext` | 04 A1, A2; 02 T10 | P4 |
| **P5g** Wall | Bulk heartbeat, `WallView`, kiosk variants (forced dark) | 04 K1, K2 | P4 |
| **P5g+** Wall token links | **new 04 K3** (M): a manager issues a revocable kiosk link for Home or one dashboard. The token stores a frozen scope (selected systems or teams) and a view, is read-only, and resolves through a TRUSTED reader that emits a public-safe DTO allow-list (pattern: the status-page widget DTOs). It has an optional expiry, `lastUsedAt`, rate limiting, and a "Wall links" list with revoke. Handler-enforced authz gets a behaviour test plus an `accessNote`. Procedures get `meta.ai` (create excluded, as with tokens) | **new** | P5g |
| **P5h** Sweep | Repo-wide visual sweep, one PR per package; public status page (brand override moves to `--link`) and notification email chrome (M17); screenshot baselines | 01 F7, F9, F10 | P1 |
| **P6** Guards | `check:ia`, the style lint at error level, token contrast test, story coverage, Storybook test-runner plus axe, `check:docs-ui-paths`, `check:manage-capabilities` extended to settings; publish `@checkstack/eslint-plugin` | 06 P6, 02 T3, 05 T3; **new** for test-runner and package | from P1 |
| **P7** Telemetry | Findability telemetry (admin opt-in, aggregate only): search-then-navigate, dead-end clicks and time to reach a page; procedures with `meta.ai`; a docs page on what is collected | **new** (06 section 1.15) | P4 |
| **P9** Merge and release | Final `main` merge, full e2e on the branch, docs and docs-index sweep, removal of deprecated slots and old components (03 T13, 04 X1, 05 T14), release with `@checkstack/ui` 2.0.0 | 06 P9, 02 T13 | all |

**Parallelism.**
- P1, P2, P3 and P6 touch separate files and can start at the same time.
- After P4, the P5 tracks each own different plugin packages, so they run in parallel.
- The only cross-track edge is P5b's banner needing P5a's `triage.getIssues`; the fallback above covers it.

**Branch hygiene.** Because the branch lives for weeks, keep route and shell edits on `main` to a minimum during this time, and have the branch owner resolve conflicts in the weekly merge. Generated files (docs index, SDK, lockfile) are regenerated, not hand-merged (the same rule the PR preview tool uses).

## 5. Rules every PR in this plan follows

These come from `CLAUDE.md` and `.claude/rules/`, applied to this work.

1. **AI parity.**
   - Every new procedure declares `meta.ai`. That covers `triage.*`, `navigation.*`, `getUiPreferences`, `catalog.getSystemSituation` / `getSystemActivity`, `secrets.getSecretUsage`, the anomaly list reads, `getBulkSystemHeartbeat` and every other new read.
   - Pluggable parts are discoverable through read tools: tabs, issue kinds and settings pages.
   - A new `ai.getUiLocation` tool (06 P9) answers "where in the UI is X" from the IA tree, and is never hard-coded prose.
   - Run `check:ai-exposure` and `check:ai-surface`. New hand-authored sources go into `HAND_AUTHORED_SOURCES`.
2. **Dependency direction.**
   - `triage` and `navigation` are platform plugins. Domains contribute through extension points, and neither imports a domain package.
   - Catalog contributes the scope and names to triage.
   - No new platform -> domain imports (M13).
   - Run `typecheck:references:generate` after every dependency change.
3. **RLAC.**
   - Every route that moves keeps or gains `manageCapability`.
   - Gating bugs found in 02 are fixed in P3: the health-checks entry is visible with read but the route requires manage; run history requires manage; and some routes have no `accessRule`.
   - Pickers use `useManageableResources`.
   - New write procedures pick an `instanceAccess` mode: acknowledge uses `idParam` on system manage (M9); snooze and star are user-scoped; secrets follow the full team-scoping checklist (M18). Handler-enforced authorization gets a behaviour test plus an `accessNote`; this covers the multi-stream reads in E3 and the triage per-user gating.
4. **State and scale.**
   - The triage aggregate uses the shared `CacheManager` with invalidation on change signals.
   - Ack, snooze, starred, recent, preferences, tokens and kiosk links live in Postgres.
   - Pod-local caches are not allowed.
   - Each stateful PR answers the three state-and-scale questions in its changeset.
5. **Migrations** are append-only and generated: `theme-backend` (prefs), `auth-backend` (personal access tokens, secret grant copy), `catalog-backend` (environment `isDefault`), `secrets-backend` (owner team, `rotateEveryDays`, `rotatedAt`), `navigation-backend` (new), `triage-backend` (new), `healthcheck-backend` (config change log), `incident-backend` (`INC-<n>` plus backfill), `gitops-backend` (sync events), `automation-backend` (runs-by-system index).
6. **Performance.**
   - Respect `isLowPower` and Reduce motion: no infinite animation and no blur. The heartbeat strip stays static.
   - Per-row slot fillers in the Systems table follow the memoization rules in `performance.md`.
7. **Opaque surfaces.** Every bordered box declares `bg-surface` or `bg-inset`, and the style lint enforces it.
8. **Docs.**
   - Each PR updates its pages under `docs/src/content/docs/`.
   - The pages that change are listed in 06 section 1.11; 22 of them name sidebar locations.
   - Each such PR also runs `bun run generate:docs-index` and adds an `@checkstack/ai-backend` patch changeset.
   - New `@checkstack/ui` components get Storybook stories.
9. **Changesets.**
   - Minor bumps with BREAKING notes (beta), except `@checkstack/ui` 2.0.0 (M3).
   - The BREAKING list is in section 7.
10. **Tests.** Use `bun run test`. Logic goes into pure `*.logic.ts` modules with tests. The 42 e2e specs with about 250 `goto()` calls are migrated to `resolveRoute`, and the redirect table gets one e2e spec that visits every old URL.

## 6. New packages and contracts at a glance

| Package / contract | Owner phase | Purpose |
|---|---|---|
| `core/common` `ia.ts`, `status.ts`, `time-range.ts` | P3, P1, P4 | IA tree, `StatusKind` / `worstStatus`, time grammar moved out of `dashboards-common` |
| `triage-common/-backend/-frontend` | P5a | Issues extension point (moved from ai-backend), scope, tasks, ack / snooze, Home |
| `navigation-common/-backend/-frontend` | P4 | Starred, Recent, default environment; contributes Starred scope to triage |
| `auth-backend` personal access tokens | P5e+ | Personal API tokens |
| Kiosk links (owned by `triage` for Home, `dashboards` for dashboards) | P5g+ | Anonymous wall screens |
| `@checkstack/eslint-plugin` (new, published) | P6 | Porcelain style rules for every plugin |
| `settings-frontend` (+ descriptor in `common`) | P5e | Settings shell and search; `infrastructure-frontend` is deleted (05 proposal; `infrastructure-common` keeps the descriptor) |
| `catalog-common` `system-tabs.ts`; `catalog-backend` `systemHubExtensionPoint` | P5b | Hub tabs and activity |
| `telemetry-common` `SignalsExplorerTabSlot` | P5d | Signals explorer |
| `secretReferenceExtensionPoint` + `secrets.getSecretUsage` | P5e | One secrets page with "used by" |
| `theme-common` `getUiPreferences` / `setUiPreferences` | P2 | Density, reduce motion |
| frontend-api: `ShellHeadlessSlot`, `TopBar*Slot`, `ShellRightPanelSlot`, `IaBadgeSlot`, `HomeViewSlot`, `useGlobalScope`, page context, kiosk | P2-P4 | Shell contract |
| Scripts: `check:ia`, `check:docs-ui-paths`; contrast, story-coverage and axe tests | P6 | Guards |

## 7. BREAKING changes (for changeset notes)

All of these ship together in the switch release.

- **frontend-api:**
  - `NavEntry` becomes `NavPresentation`; `group`, `label` and `order` are removed.
  - The Navbar slots are removed in favour of `ShellHeadlessSlot` and the `TopBar*Slot`s.
  - `HomePageSlot` is replaced by `HomeViewSlot`.
- **common:**
  - `RouteDefinition` gains `fullPath`; `resolveRoute` returns mounted paths.
  - Core plugin URLs change. Redirects are permanent, but stored external links take a redirect hop.
  - `createRoutes` rejects a `mount` outside `RESERVED_MOUNTS` for non-core plugins.
- **ui (2.0.0):**
  - `AmbientBackground`, `StatusCard`, `MetricTile` and `AnimatedNumber` are removed.
  - `RadialGauge` is replaced by `SloScale`, `UptimeRibbon` by `HeartbeatStrip`, `HealthBadge` by `StatusBadge`.
  - `StatusBadge` props change.
  - All token values change; `--primary` is no longer violet; aurora tokens are removed.
- **theme:** the low-power setting and FPS probe are replaced by Reduce motion; density and reduce motion move to the server.
- **AI / MCP:**
  - The `system.issues` output shape changes; the tool name is kept.
  - `SystemSignal*` types move to `triage-common`, with re-exports kept for one release.
  - Health-check signals become one per check instead of one per system.
- **Secrets:** `gitops.secret.*` access rules are replaced by `secrets.secret.*` (grants migrated); secrets become team-scopable.
- **Status page:** the brand colour override moves from `--primary` to `--link`.
- **Third-party plugins:** routes must declare `ia`; the scaffold template's `group: "Workspace"` is replaced; the plugin-author migration guide ships with P3.

## 8. Maintainer answers and remaining follow-ups

All 27 open questions were answered on 2026-12-07; the answers are decisions M1-M22 and D12 / D16 in section 2.

Out of scope, tracked as follow-ups:
- **Layering inversion** (M13): replace the `catalog-common` imports in `auth-`, `automation-`, `ai-` and `status-page-frontend` with extension points.
- **On-call schedules, paging integrations and incident action items** (M10).

## 9. Verification log

| Section | Claim spot-checked | Result |
|---|---|---|
| 01 | Violet `--primary` / `--ring` / `--chart-1` at `core/ui/src/themes.css:11,46,49` | confirmed |
| 01 | `AmbientBackground` wraps the shell at `core/frontend/src/App.tsx:312` | confirmed |
| 01 | CSP is set only for `/api/*` (`core/backend/src/index.ts:380-385`) | confirmed |
| 01 | Contrast of the proposed text tokens; input border `#85877F` too thin (3.07 on inset) | confirmed, replaced (section 3) |
| 02 | Active nav uses URL prefix matching (`Sidebar.logic.ts:154`) | confirmed |
| 02 | `/config` routes in catalog, healthcheck, infrastructure, incident, maintenance, queue, slo | confirmed (7, including queue) |
| 02 | Health-check routes are gated on `configuration.manage` while the nav entry uses `read` (`healthcheck-frontend/src/index.tsx:71,87`) | confirmed |
| 02 | Queue user menu links to an unregistered `/queue/config` | confirmed |
| 03 | `SystemDetailPage` loads every system and every group (`:164-169`) | confirmed |
| 03 | `dependency.systemDependencies` is defined but not registered | confirmed |
| 03 | GitOps secret procedures proxy to the secrets store (`gitops-backend/src/router.ts:321+`) | confirmed |
| 04 | `system.issues` is an AI-only tool (`ai-backend/src/tools/system-issues.ts:195`) built from `ai.systemSignalsExtensionPoint` | confirmed |
| 04 | Exactly 6 backends contribute signals (healthcheck, slo, incident, maintenance, anomaly, dependency) | confirmed |
| 04 | `automation.listRuns` exists (`automation-common/src/rpc-contract.ts:247`) | confirmed |
| 06 | Scaffold template `group: "Workspace"` (`core/scripts/src/templates/frontend/src/index.tsx.hbs:34`) | confirmed |

Not verified (flagged by the authors):
- where the health-check notification defaults and retention settings are reached in the UI today;
- whether logstream events have a `(stream_id, ts desc)` index, which E3's multi-stream reads need. Check this before E3.

## 10. Sources

- Sections: [00 brief](sections/00-brief.md), [01 foundation](sections/01-foundation.md), [02 shell and navigation](sections/02-shell-navigation.md), [03 system hub](sections/03-system-hub.md), [04 Home, Monitors, Incidents, Explore, Automations, wall](sections/04-home-monitors-explore.md), [05 Settings](sections/05-settings.md), [06 delivery](sections/06-delivery.md).
- Research: [`research/navigation-research-report.md`](research/navigation-research-report.md) and the notes beside it.
- Design: Claude Design canvas, page "round3" (`R3Home`, `R3System`, `R3SystemDark`, `R3Signals`, `R3Wall`, `R3Settings`, `R3Foundations`).
