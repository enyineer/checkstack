# WP8 A5 (status-page domain renderers move to their owners) status

Closes WP7 M16 "status-page built-in renderers / public detail views" and "Considered and accepted" item 1 of `WP7-status.md` (the renderers did NOT stay in status-page-frontend).

## Moved

| Widget type (persisted id, unchanged) | Old | New |
|---|---|---|
| `statuspage.incidents` + public `incident` detail page | `core/status-page-frontend/src/renderers.tsx`, `pages/PublicEventDetailPage.tsx` | `core/incident-frontend/src/status-page/` |
| `statuspage.maintenance` + public `maintenance` detail page | same | `core/maintenance-frontend/src/status-page/` |
| `statuspage.banner`, `.systemHealth`, `.groupStatus`, `.uptime` | same | `core/healthcheck-frontend/src/status-page/` |

status-page-frontend keeps only the content widgets (text, heading, links, image, divider) and the generic host.

## Mechanism

The existing one, extended: a lean Module Federation remote per owning plugin (`checkstack.publicRemote`, `vite.config.ts` with `defineFederationRemote({ entry: "./src/public-plugin.tsx", sharedSet: "lean" })`), `rendererRemote` on the backend widgets, `COPY dist` in the Dockerfile and the path in the CI build upload. Chosen over a build-time manifest because the page response already lists exactly the remotes a page needs (`rendererRemotes`, derived from its widget types), the lean public bundle already loads them on demand, and a third-party plugin installed at runtime uses the identical path (its `rendererRemote` is served from `runtime_plugins/`), so one mechanism covers core, custom domain and runtime plugins.

Supporting changes:
- `@checkstack/status-page-frontend/public-kit` (subpath export): `Section`, `UpdatesTimeline`, `DetailShell`, `Description`, `usePublicMentions`, ... The remotes import only this, never the plugin's admin `index.tsx`.
- Mentions and detail hrefs reach a renderer as the props `resolveMention` / `buildDetailHref` (the two status-page contexts are gone): a remote does not share the host's React contexts (lean share set is `react` + `frontend-api`).
- `defineStatusWidgetRenderer({ idNamespace })` mirrors the backend `idNamespace` and throws for a plugin that is not on `WIDGET_ID_NAMESPACE_ALIASES` (also closes the "built-in renderer could be shadowed" caveat).
- `PublicEventDetailHost` loads the page's `rendererRemotes` before it looks for a filler (spinner, never a premature not-found); `LoadRendererRemotes` may return a promise. No built-in detail kind remains; the routes `statuspage.incident` / `statuspage.maintenance` became one generic `statuspage.event` (`/view/:slug/:kind/:id`, public URLs unchanged; `route-baseline.json` and `gate-visibility-baseline.json` updated for the renamed id).
- Renderer extension id is now `<pluginId>.widget-renderer.<id>` (the old `<id>.renderer` could not express a widget named like its plugin, `maintenance`); not persisted anywhere. `frontend-extension-ids.json` regenerated, and `scripts/lib/frontend-extension-ids.ts` now snapshots every `core/*-frontend/src/public-plugin.tsx`.
- Public mapping duplicates (`severityStatus`, incident/maintenance status kinds) now derive from each plugin's canonical presenters, with tests that fail on drift.

## Migrations

None. Widget type ids in stored layouts are unchanged (grepped the backend and the DB schema; the namespace alias list is untouched).

## Guards

- `scripts/platform-no-domain-literals.test.ts`: two new forbidden patterns (a domain widget id; a domain widget DTO schema) over the platform frontends. Failure proof: appending `BUILTIN_WIDGET_IDS.incidents` and an `IncidentsDtoSchema` import to `status-page-frontend/src/renderers.tsx` failed the two new cases; restored, green.
- `scripts/public-renderer-remotes.test.ts` (new): every backend `rendererRemote` names an existing `publicRemote` package with `build`, a lean federation `vite.config.ts` and `public-plugin.tsx`; every `publicRemote` package is named by a widget, COPYed in the Dockerfile and uploaded by CI. Failure proof: pointing the incident widget at a non-existent package failed 2 cases; restored, green.
- `scripts/slot-reads.test.ts` is satisfied by `optionalReads` on the detail fillers (declared, not gating: the public bundle's visitor holds no rule).

## Tests

Moved and extended: `IncidentsWidget.test.tsx`, `MaintenanceWidget.test.tsx`, `HealthWidgets.test.tsx`, `IncidentDetailView.test.tsx`, `MaintenanceDetailView.test.tsx`, `public-status.test.ts` (x2), `PublicEventDetailHost.test.tsx`, `renderers.mentions.test.tsx` (Text block, via the prop), `renderers.test.ts`, `slots.test.tsx` (idNamespace, props), `UpdatesTimeline.test.tsx`, backend `rendererRemote` tests for the three owners.

E2E (own throwaway Postgres on :55498, port 3198): new `core/e2e/tests/status-page-owner-renderers.spec.ts` publishes a page with banner, systemHealth, groupStatus, uptime, incidents, maintenance (real TCP check runs, an incident with an update plus a resolved one, an in-progress window) and asserts all of it on `/statuspage/view/<slug>` and on a verified custom domain (an edge-proxy route sets `X-Forwarded-Host`; the host is marked verified in the DB since DNS cannot be proven in a test), that exactly the three owner remotes were fetched, that both detail pages render at the host root, and that an unknown kind is a neutral not-found. Run together with `status-page.spec.ts`, `status-page-announcement.spec.ts`, `status-page-event-rendering.spec.ts`, `announcement.spec.ts`: 92 passed. Screenshots: `plans/extensibility-1.0/screenshots/wp8-status-page-{same-origin,custom-domain,custom-domain-incident}.png`.

## Not done / out of scope

- Nothing from the brief. Observation only: the backend public endpoints `getPublishedIncident` / `getPublishedMaintenance` (and `resolveDetail`) still live in the status-page contract; they are backend, not renderers, and were not part of this item.
