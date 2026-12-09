---
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/triage-frontend": minor
"@checkstack/dashboards-common": minor
"@checkstack/dashboards-backend": minor
"@checkstack/dashboards-frontend": minor
---

Dashboard wall links and the wall-link environment picker.

- Triage: wall links gain a `view` (`home` or `dashboard`) with a `dashboard` scope. `triageWallViewExtensionPoint` lets a plugin contribute a view (`authorizeCreate`, `read`); the anonymous endpoint answers `{ state: "view" }` for it. The create dialog chooses Home or a dashboard (`WallLinkViewSlot`) and offers an environment picker for Home links (`WallLinkEnvironmentPickerSlot`). The same token, expiry, rate-limit and per-client-limit rules apply to every view.
- Dashboards: `dashboardSnapshotExtensionPoint` lets a data source contribute a server-side snapshot reader. The `dashboard` wall view resolves every panel as the link's creator, re-validated on each read (narrowed to what the creator can still read, revoked when the dashboard is gone or no longer viewable), bounded in size and cached 30 s on the shared cache. Widgets and data sources without a reader render a "Not available on wall screens" tile. `?kiosk`-style dark wall rendering with no chrome.
- Not breaking relative to 0.x (new in 1.0): `WallLinkScope` gains a `dashboard` variant, so exhaustive switches over it need a new case; `getWallLinkSnapshot` can return `{ state: "view" }`.
