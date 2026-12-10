---
"@checkstack/catalog-backend": minor
"@checkstack/catalog-common": minor
---

Provide the four automation target dimensions (systems, groups, environments, teams) for outcome triggers and conditions.

- `systems`: search, names and readability through the caller's own catalog reads.
- `groups`: the group's members; at save time a group with members hidden from the author counts as unreadable.
- `environments`: the systems linked to the environment.
- `teams`: the systems a team owns or edits, directly or through a group grant (viewer grants excluded).
- Group-membership and environment-link writes report a target membership change through one seam, so `first` / `all` outcome triggers can re-evaluate.
- New index `systems_groups_group_idx` for member lookups by group.
- catalog-common: new `listUnreadableCatalogResources` returns every unreadable system and group id at once (two reads in total); `assertCatalogResourcesReadable` now uses it instead of one read per system.
