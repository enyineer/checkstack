---
"@checkstack/auth-frontend": minor
"@checkstack/auth-common": minor
"@checkstack/ai-backend": patch
---

The role editor is now a full page instead of a dialog. **New role** opens `/settings/access/role/new`, **Duplicate** opens it with a copy (`?from=<role id>`) and **Edit** opens `/settings/access/role/<role id>`, each gated by the procedure its save calls (`createCustomRole` / `updateCustomRole`). The page groups the editor into Basics, Starting point (with a preview of what the chosen preset is for and how many capabilities it includes), Capabilities (searchable matrix) and Extra access rules (collapsed unless the role has some), with a sticky save bar that summarizes the role, jumps to a missing name and still opens the diff review before anything is saved. Cancel and leaving with unsaved changes ask first, Ctrl or Cmd + S saves, and a saved role returns to the roles list. Opening a built-in preset offers to duplicate it, the Anonymous role points to Guest access, and an unknown role says so instead of showing an empty form.

`@checkstack/auth-common`: `accessSettingsPage` declares the `roleCreate` and `roleEdit` sub-routes.

`@checkstack/ai-backend`: the docs index reflects the updated "Teams and access" page (custom role editor).

Internal changes: `RoleDialog` (and `RoleDialogMode` / `RoleDialogProps`) is removed from `@checkstack/auth-frontend`, and `RolesTab` no longer takes `accessRulesList`; the editor page loads the access rules itself.
