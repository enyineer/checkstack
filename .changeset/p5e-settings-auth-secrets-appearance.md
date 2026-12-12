---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/secrets-frontend": minor
"@checkstack/theme-common": minor
"@checkstack/theme-backend": minor
"@checkstack/theme-frontend": minor
"@checkstack/tips-common": minor
"@checkstack/tips-backend": minor
"@checkstack/tips-frontend": minor
---

Personal and organization settings pages for auth, secrets and appearance.

- Auth: Profile and API tokens (Personal), Teams and access (Teams, Users, Roles, API keys tabs) and Sign-in (strategies, registration, MCP server) (Organization). `/auth/settings?tab=*` redirects to the matching section via `authLegacyRedirects`.
- Secrets: one list with used-by chips, owner team, rotation status with a due filter (`?filter=`), a used-by filter (`?usedBy=`), mark rotated, rotation policy, and delete that lists the references and asks before force-deleting a secret still in use.
- Appearance (`/settings/appearance`): theme, density and motion; the tips plugin contributes "Show tips again".

Upgrade notes (not a breaking change to any package API):
- `AuthSettingsPage` and `TeamsPage` were replaced by `AccessSettingsPage` and `SignInSettingsPage`; the theme and tips user-menu toggle items were removed in favour of the Appearance page.
