---
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/triage-frontend": minor
"@checkstack/frontend": minor
"@checkstack/frontend-api": patch
---

Save the Home view (Triage | Dashboard) and the triage scope (Starred / My teams / All) per user on the server instead of per browser.

- `triage.getHomePreferences` / `triage.setHomePreferences` (own row only, AI-exposed) backed by the new `triage_home_preferences` table (new migration, removed with the user).
- A `?view=` / `?scope=` link still overrides for that visit but no longer overwrites the saved choice; only the switches save.
- The first signed-in load imports the old localStorage choices once when nothing is saved, then stops reading localStorage.
- The Home sidebar badge and the favicon follow the SAVED scope (not the URL), so they agree across devices. Home renders a skeleton until the saved preference resolves, so the scope switch no longer flashes every scope.
- Not breaking relative to 0.x (new in 1.0): `checkstack.home.view` / `checkstack.home.scope` in localStorage are no longer read after the one-time import, `selectHomeView` takes `saved` instead of `stored`, and `@checkstack/frontend` now depends on `@checkstack/triage-common`.
