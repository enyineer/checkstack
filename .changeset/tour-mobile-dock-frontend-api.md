---
"@checkstack/frontend-api": minor
---

Right-hand panels can declare how they present themselves on a narrow screen: `ShellRightPanelMetadata.mobilePresentation` is `"sheet"` (default, the modal sheet, unchanged) or `"bottom-dock"` (a non-modal card docked to the bottom edge below `lg` that the panel can fold to one row). `ShellRightPanelContext` now also carries `presentation`, `collapsed` and `setCollapsed`; the shell supplies them, a panel that ignores them keeps working. New `resolveMobilePresentation`.

New shell capability `useShellNavigation()` / `ShellNavigationContext`: a feature asks the shell to show a sidebar entry by its `data-tour` anchor (`revealNavEntry({ anchor })` opens the mobile drawer and unfolds the group that holds it, `clearReveal()` ends it). Includes `isNavAnchor` and `revealTarget`.
