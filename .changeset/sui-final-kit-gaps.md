---
"@checkstack/ai-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/command-frontend": patch
"@checkstack/dashboard-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/oncall-frontend": patch
"@checkstack/pluginmanager-frontend": patch
"@checkstack/problems-frontend": patch
"@checkstack/queue-frontend": patch
"@checkstack/script-packages-frontend": patch
"@checkstack/settings-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/tips-frontend": patch
"@checkstack/triage-frontend": patch
"@checkstack/ui": minor
"@checkstack/voice-frontend": patch
"@checkstack/healthcheck-browser-frontend": patch
"@checkstack/healthcheck-http-frontend": patch
"@checkstack/healthcheck-push-frontend": patch
---

Shared UI kit gaps closed and their workarounds removed. `@checkstack/ui`: `SegmentedControl` (plain single choice) is a real radio group (`role="radiogroup"`/`radio`, one tab stop, arrow keys) with a per-option `ariaLabel`; `ListboxOption` is keyboard reachable and operable (click, Enter, Space), takes `trailing`, `onHover`, `multiline` and `managedFocus`; `FormError` gets `live={false}` for error values in table cells; `OptionCardGroup` gets an `action` mode, `descriptionAs` and keeps a group whose value matches none of its cards tabbable; `Chip` gets `tone`, a non-toggle `onClick` (popover trigger) and forwards its ref and props; `Subheading` takes `id` and `tabIndex`; `Panel` can render as `article`; `RadioGroupItem` takes `id`; `Disclosure` takes `disabled`; `DropdownMenuItem` takes `ariaLabel`; `Button variant="link" size="inline"` is inline-flex when it holds an icon; new `RowButton` for list rows that are one button. Call sites in the command palette, automation, secrets, health checks, catalog, dashboards, logs, voice, tips, triage, the maintenance and announcement editors now use them. Maintenance window labels and the announcement schedule summary render in the display time zone, and the UI-kit guard now also scans plain `.ts` logic modules for date-fns formatting and hard-coded locales.
