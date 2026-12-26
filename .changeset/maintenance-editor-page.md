---
"@checkstack/maintenance-frontend": minor
"@checkstack/maintenance-common": minor
"@checkstack/maintenance-backend": patch
"@checkstack/ai-backend": patch
---

Scheduling and editing a maintenance window now happens on a full-page editor instead of a dialog: `/maintenance/new` (with `?system=<id>` to pre-select a system) and `/maintenance/<id>/edit`. `maintenanceRoutes` gains the `create` and `edit` routes (in the breadcrumbs under Maintenance and under the window). The page groups the fields into **What**, **When**, **Affected systems**, **Notifications** and (on create) **Ownership**, with one Save in a sticky save bar that lists what blocks the save and jumps to it, reads back what the save does, and supports Ctrl or Cmd + S. The **When** section keeps the duration chips and "moving the start keeps the duration", adds **Start now**, and previews the window in words (for example "Today 04:21 to 05:21 (1 hour)"). New windows default to the first quarter hour at least an hour out, lasting one hour. The maintenance page gains an **Edit** button for managers; the list's edit action, "Schedule maintenance" buttons, the system page action and the command palette command now navigate to the editor, and an old `/maintenance?action=create` link forwards to it. After a save the window's page opens.

Internal changes: the `MaintenanceEditor` dialog component is removed (it was internal to `@checkstack/maintenance-frontend`), and `scheduleMaintenanceHref` is replaced by `scheduleMaintenancePath({ systemId? })`, which returns the editor route.

The AI docs index reflects the updated maintenance guides (schedule a maintenance window, silence alerts, maintenances concept, UI tour).
