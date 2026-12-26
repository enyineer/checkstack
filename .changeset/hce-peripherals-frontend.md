---
"@checkstack/healthcheck-frontend": minor
---

Health check editor extension slots, quick start and settings page.

- New typed slots `HealthCheckEditorSectionSlot` (a check-level section in the editor) and `AssignmentSettingsSectionSlot` (a section in the per-system settings sheet). A filler registers an `EditorSavePart` through `registerPart` (or `useEditorPartRegistration`) and saves with the page's one Save; `useEditorParts` collects and saves the parts. `sectionAnchor` is exported for deep links into an editor section.
- The quick start is schema-driven: featured type chips, only the fields a type cannot work without (rendered from its config schema), an optional system, then **Continue in editor** (opens the create page with the draft) or **Create and start**.
- The **Configure** tab is gone from Monitors > Health checks. Platform notification defaults live on the new **Settings > Platform > Health checks** page (`/settings/health-checks`); `/health-checks?tab=configure` redirects there.
