---
"@checkstack/triage-frontend": patch
"@checkstack/dashboard-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/backstage-frontend": patch
---

Adopt the shared `@checkstack/ui` components in the triage, dashboard, dashboards, status page and Backstage screens: option cards, radio groups, segmented filters, icon buttons, copy buttons, panels, fact lists, tables and relative times replace hand-rolled markup, and the public status page `Section` and back link now draw with the kit. Counts in the Home verdict and coverage lines use the shared locale-aware number formatter instead of a hard-coded `en-US`. The Home verdict and fleet health severity filters are now a segmented control: the accessible names read "Down 1" instead of "Show only down systems".
