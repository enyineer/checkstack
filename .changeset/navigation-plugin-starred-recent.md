---
"@checkstack/navigation-common": minor
"@checkstack/navigation-backend": minor
---

New platform plugin `navigation` for the user's Starred items, Recent items and navigation preferences.

- `navigation-common` exports the `navigationContract` / `NavigationApi` client definition, `NavTargetSchema` (a `resource` target by qualified type + id, or a `page` target by route id with optional params and search), the stable `navTargetKey({ target })`, `NavItemSchema`, `NavItemKindSchema`, `NavPreferencesSchema`, and the `RECENT_LIMIT` (20) / `STARRED_LIMIT` (100) caps.
- Procedures (all for the signed-in user's own rows only): `listStarred`, `star` (idempotent; rejects a new star with `CONFLICT` at the cap), `unstar`, `reorderStarred`, `listRecent`, `recordVisit` (prunes to the 20 newest in the same transaction), `getPreferences` and `setPreferences` (`defaultEnvironmentId`).
- Resource labels are refreshed on read through the core resource resolver registry (one batched lookup per resource type); an item whose resource was deleted is left out of the list.
- AI: every procedure except `recordVisit` (shell telemetry) is exposed as a tool, and the backend contributes a `navigation.starring` guidance section. A deleted user's navigation state is removed on `userDeleted`.

State and scale:

1. Where the state lives: the Postgres tables `user_nav_item` and `user_nav_preference` (navigation-backend's own schema).
2. Same answer on every pod: yes; every read goes to those tables, with no pod-local cache.
3. Duplicated anywhere: no.
