---
"@checkstack/gitops-frontend": minor
"@checkstack/gitops-common": minor
"@checkstack/ai-backend": patch
---

The GitOps provider editor is now a full page instead of a dialog: Settings > GitOps > New provider (`/settings/gitops/provider/new`) and the provider's own page (`/settings/gitops/provider/:providerId`), declared as `gitopsRoutes.routes.providerCreate` / `providerEdit` sub-routes gated on `createProvider` / `updateProvider`. "Add provider", the empty state's "Add Git provider" and the row's "Edit provider" navigate there.

The page is reorganized by task: the provider type comes first as cards with the host's logo (locked when editing), then the type's own form sections (for GitHub and GitLab: Repository, Access, Sync) each get their own collapsible card with a one-line summary (a secret only reads "stored" or "set"). One sticky save bar says what the save does, lists every blocker with a jump link (Save jumps to the first instead of saving), offers Discard and Cancel, and supports Ctrl/Cmd+S; leaving with unsaved changes asks first. After a save the page returns to the providers list.

Internal change: the internal `ProviderEditor` dialog component is removed (it was not exported from the package).

The docs index now reflects the updated GitOps quickstart (the provider editor page).
