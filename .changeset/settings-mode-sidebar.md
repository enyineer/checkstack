---
"@checkstack/frontend-api": minor
"@checkstack/frontend": minor
"@checkstack/settings-frontend": minor
---

Settings is its own mode. Under `/settings` the app sidebar's contents are replaced by the settings navigation: "Back to app" on top (returns to the last location outside Settings, falling back to Home), the settings search, then the Personal / Organization / Platform page list. A phone's drawer shows the same list and the search moves to the top of the page body. The mode always draws docked (224px), whatever the saved docked or rail choice is.

- `@checkstack/frontend-api`: new `SidebarModeSlot` (context `{ mode: "docked" | "drawer", onNavigate?, backTo }`, metadata `{ pathPrefix, label }`) with `SidebarModeContext` and `SidebarModeMetadata`. The shell resolves the mode from the URL and never imports the plugin that fills it.
- `@checkstack/frontend`: the sidebar renders the active sidebar mode, remembers the last app location for "Back to app" and moves focus to the page when the mode changes. New pure helpers `resolveSidebarMode`, `isUnderPathPrefix`, `effectiveSidebarMode` and `nextBackTo`.
- `@checkstack/settings-frontend`: fills `SidebarModeSlot` for `/settings`. `SettingsShell` no longer renders its own side column (behaviour change: the page gets the full width); `SettingsNav` is always visible and takes `onNavigate`.
