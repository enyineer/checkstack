---
"@checkstack/status-page-common": major
"@checkstack/status-page-frontend": major
"@checkstack/healthcheck-frontend": major
"@checkstack/incident-frontend": major
"@checkstack/maintenance-frontend": major
"@checkstack/healthcheck-backend": minor
"@checkstack/incident-backend": minor
"@checkstack/maintenance-backend": minor
"@checkstack/frontend": patch
---

The status-page domain widgets are now drawn by the plugin that owns each one, from that plugin's lean public Module Federation remote, instead of by `status-page-frontend`. status-page-frontend no longer contains any domain renderer, widget type id or DTO schema of a domain widget, and the lean public bundle (which loads no plugin up front, so also the custom-domain host) loads the owners' remotes on demand, exactly like a third-party widget.

- `incident-frontend` draws the `incidents` widget and the public `incident` detail page.
- `maintenance-frontend` draws the `maintenance` widget and the public `maintenance` detail page.
- `healthcheck-frontend` draws the banner, system health, group status and uptime widgets.
- Each of the three is now a public remote (`checkstack.publicRemote`, a `build` script, `vite.config.ts` and a lean `src/public-plugin.tsx`), and its backend widgets declare `rendererRemote`, so the published-page response lists the remote a page needs. The Dockerfile copies each remote's `dist/` and the CI build uploads it.
- Persisted widget type ids are unchanged (`statuspage.incidents`, `statuspage.maintenance`, `statuspage.banner`, `statuspage.systemHealth`, `statuspage.groupStatus`, `statuspage.uptime`), so no data migration is needed.
- A plugin that owns a `statuspage.*` widget passes the new `idNamespace` to `defineStatusWidgetRenderer`; it throws for a plugin that is not on `WIDGET_ID_NAMESPACE_ALIASES`, so a renderer can no longer shadow another plugin's widget.
- The public detail host loads the page's renderer remotes before it looks for the filler, so a detail page on a custom domain renders the owner's page.
- `@checkstack/status-page-frontend/public-kit` is the new entry plugin authors build renderers and public detail pages with (`Section`, `UpdatesTimeline`, `DetailShell`, `usePublicMentions`, ...).

BREAKING CHANGES:

- `StatusDetailLinkContext` and `StatusMentionContext` are removed from `@checkstack/status-page-frontend`. A renderer now receives the optional props `resolveMention` and `buildDetailHref` (`StatusWidgetRendererProps`), which `BlockRenderer` passes. A renderer from a plugin's remote cannot read the status-page bundle's React contexts, so a context-based renderer never saw a resolver.
- `BuildDetailHref` moved from `@checkstack/status-page-frontend` to `@checkstack/status-page-common` (with the new `PublicMentionResolver`).
- `PublicIncidentDetailView`, `PublicMaintenanceDetailView`, `severityStatus`, `incidentStatusKind`, `maintenanceStatusKind` and the built-in renderers of the six domain widgets are removed from `@checkstack/status-page-frontend`; they live in `incident-frontend`, `maintenance-frontend` and `healthcheck-frontend`.
- `pickPublicEventDetail` no longer takes `builtins`: status-page ships no built-in detail kind, every kind (including `incident` and `maintenance`) is a contributed `PublicEventDetailSlot` filler, and the first contributor in slot order wins.
- `statusPublicRoutes.routes.incident` and `.maintenance` are replaced by one generic `statusPublicRoutes.routes.event` (`/view/:slug/:kind/:id`); the public URLs are unchanged.
- `LoadRendererRemotes` may now return a promise, and `useStatusWidgetRenderers` no longer returns the domain renderers (they appear once the owner's remote registered).
- The extension id of a status-widget renderer is now `<pluginId>.widget-renderer.<id>` (was `<pluginId>.<id>.renderer`): a widget may share its plugin's name (`maintenance`), which the old form could not express.
