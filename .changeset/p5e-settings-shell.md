---
"@checkstack/settings-frontend": minor
"@checkstack/frontend-api": minor
"@checkstack/ui": minor
"@checkstack/common": minor
"@checkstack/frontend": minor
"@checkstack/command-frontend": minor
"@checkstack/command-backend": minor
"@checkstack/automation-frontend": patch
---

Settings shell: every settings page is registered through a settings descriptor.

- `createFrontendPlugin({ settings: { pages, sections } })` registers settings pages (`sectionLayout: "tabs" | "stack"`) and sections contributed to another plugin's page (with a lazy `load`, rendered by `SettingsContributedSections`, or owning their own route).
- New hooks `useSettingsPage()` and `useSettingsSectionShown(id)`; new `SettingsPageLayout` and `SettingsSection` in `@checkstack/ui`.
- The settings shell renders a left navigation with search over pages, sections and fields, grouped into Personal, Organization and Platform.
- The command palette's settings results link sections as path segments (`/settings/<page>/<section>`).
- `command-backend` registers the descriptors of host-owned pages without a backend plugin (Developer tools, Plugins).
- `RESERVED_MOUNTS["/settings"]` drops `infrastructure` and adds `queue`, `logstream`, `metricstream` and `tracestream`.

Not breaking relative to 0.x: `SettingsPageLayout`, the settings descriptors and `RESERVED_MOUNTS` are new in 1.0; the `/settings` list above is the final state.
