---
"@checkstack/ui": major
"@checkstack/satellite-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/integration-frontend": patch
"@checkstack/pluginmanager-frontend": patch
"@checkstack/telemetry-frontend": patch
---

`SettingsPageLayout` gains a structural `createAction` prop, forwarded to `PageLayout`: the page's "Create x" call to action goes there, and while an `EmptyState` with `ownsCreateAction` is mounted the header copy is hidden, so "Create satellite" appears once and returns as soon as the list has a row. Applied to Satellites, Announcements (the single button reads "New announcement"), provider connections, Installed plugins and Telemetry sources, replacing the local hacks the last two used.

BREAKING CHANGES:
- `SettingsPageLayout`'s `emptyStateOwnsActions` prop is removed (no deprecation). Move the create button from `actions` to `createAction` and set `ownsCreateAction` on the empty state that carries the same button.
