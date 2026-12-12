---
"@checkstack/triage-common": patch
"@checkstack/triage-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/screenshots": patch
---

Wall-link dialog fixes. The create dialog keeps the name and expiry when you switch between Home and Dashboard, and shows the "Pick a dashboard" / "Pick at least one system" error only after a submit attempt (leaving the name field no longer triggers it). With no visible dashboards the picker shows a link to create one (`WallLinkTargetPickerProps.onAvailabilityChange`) and Create link is disabled. The Wall links settings descriptor, subtitle and empty state now mention dashboards. The screenshot pipeline seeds a "Production overview" dashboard and wall link and captures the create dialog and the public dashboard wall.
