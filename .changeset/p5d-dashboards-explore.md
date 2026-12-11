---
"@checkstack/dashboards-common": minor
"@checkstack/dashboards-frontend": minor
---

Add the ad-hoc query page at Explore > Dashboards > Query (`/dashboards/explore`): one data-source query with a live preview and a visualization picker, seeded from the URL (`buildExploreQueryHref` / `readExploreQueryParams` in dashboards-common), and "Save to dashboard", which creates a new dashboard holding the panel. The Signals explorer opens it through "Open as query".

Also:

- `DashboardView` gains a `kiosk` variant, used when a dashboard is opened with `?kiosk`: read-only, title only, no toolbar or edit actions.
- The Dashboards card on the Explore landing page shows how many dashboards you can open.
- `PanelEditor` exports `QueryRow` (its remove button is now optional) and `CreateDashboardDialog` accepts `seedPanels` and `initialSystemId`.

Upgrade notes (not a breaking change to any package API):
- `DashboardViewProps.variant` now includes `"kiosk"`; code that switches exhaustively over the variant must handle it.
