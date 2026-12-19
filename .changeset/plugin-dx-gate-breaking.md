---
"@checkstack/auth-frontend": major
"@checkstack/catalog-common": major
"@checkstack/common": major
"@checkstack/frontend-api": major
"@checkstack/settings-frontend": major
"@checkstack/telemetry-common": major
"@checkstack/tips-common": major
---

Single serializable `Gate`, synthesized settings routes and typed route placement.

BREAKING CHANGES:
- `PluginRoute` loses `accessRule`, `manageCapability`, `nav` and `isVisible` and takes a required `gate` (`{ procedure }`, `{ signedIn }`, `{ anyRule }`, `{ managesAnyTeam }`, `{ inAnyTeam }`, `{ public }`, `{ all }`, `{ any }`). One evaluator (`evaluateGate`) guards the route, the sidebar entry, the settings landing and the command palette. Use `{ procedure: <write procedure> }` where you used `accessRule` + `manageCapability`.
- `AccessApi.useRouteAccess` is replaced by `useGateAccess(gate)` and `useGatePrincipal()`. `SettingsGate`, `evaluateSettingsGate`, `SettingsPrincipal` and `describeWhoCanChangeRoute` are removed; section gates are `Gate`s and `describeWhoCanChange({ gate })` is the single text entry.
- Settings pages produce their routes: hand-written `/settings/<page>` route specs are removed, `defineSettingsPage` takes `routes`, `section.route` and `subRoutes`, and plugins export `settingsRouteMap(page)`. `iconName` is renamed `icon`. The frontend registers `settings.pages: [{ descriptor, load, ... }]`.
- `RouteSpec` requires `ia`; a listed placement requires `icon` (a Lucide icon name); `parentRoute` is a local route key (or a route object for another plugin); `mount` is typed from `RESERVED_MOUNTS`. The `nav-visibility` helpers and the `missing-ia`, `nav-without-listed` and `settings-group-mismatch` audit kinds are removed.
- Tour anchors are built with `navAnchor(...)` (same strings); the unused `tourNodeAnchor`, `tourNavAnchor` and `tourSettingsAnchor` helpers of `@checkstack/tips-common` are removed.
- `@checkstack/telemetry-common`: `canSeeSignalsExplorer` is replaced by the `SIGNALS_EXPLORER_GATE` gate.
- `@checkstack/catalog-common`: a system tab's `emptyState.actionId` is replaced by `emptyState.action`, a typed extension reference.

Route ids, paths and legacy redirects are unchanged; six settings pages gain a `:section` deep-link route.
