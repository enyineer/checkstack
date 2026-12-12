---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
---

Caller-scoped resource pickers for every editor.

- `auth.pickResources` takes `excludeIds`: ids the form rules out (the edited object, what it already links) are never offered, and are left out on the server before paging so a page is never short.
- New `ScopedResourcePicker`, `usePickResourcesSource` and `useResourceNames` in `@checkstack/auth-frontend`: the shared `ResourcePicker` over `auth.pickResources` (read or manage), and name resolution for ids a page already holds without loading every resource.
- The Teams grant picker is now the shared `ResourcePicker` UI over the grant searches.
- The role editor, its review dialog, team access, team grants, team and application dialogs show validation and save errors inline instead of in toasts.
