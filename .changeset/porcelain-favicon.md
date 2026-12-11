---
"@checkstack/frontend": minor
"@checkstack/frontend-api": minor
"@checkstack/status-page-frontend": minor
"@checkstack/healthcheck-frontend": patch
"@checkstack/about-frontend": patch
---

Porcelain app mark and live worst-status favicon.

- `@checkstack/frontend-api`: new `AppStatusSlot` (`core.layout.app-status`). Plugins render a filler that reports a `StatusKind` per source id; the host aggregates the reports into the favicon and title prefix.
- `@checkstack/frontend`: the header uses the new `AppMark`; the static favicon is the ink mark with a dark-mode variant; the shell swaps the favicon for the worst reported status (down, degraded, maintenance) and prefixes the document title.
- `@checkstack/healthcheck-frontend`: contributes the health-based `AppStatusSlot` filler (worst health across readable systems).
- `@checkstack/status-page-frontend`: public status pages without a custom logo show the overall status in the favicon.
- `@checkstack/about-frontend`: the About hero uses `AppMark`.

Upgrade notes (not a breaking change to any package API):
- the favicon and document title now change while the app is open when a system is degraded, down or in maintenance.
