---
"@checkstack/catalog-frontend": minor
"@checkstack/dashboard-frontend": patch
---

Make catalog editing easier to find for global and team-scoped managers.

- The catalog page header now shows a prominent **Manage catalog** button, and an **Add system** button that opens the create dialog directly when you may create systems. Both replace the small "Manage catalog" text link.
- System detail pages show an **Edit system** button (name, description, custom fields) when you can edit that system and it is not GitOps-managed, so you no longer have to go through catalog management.
- The dashboard's System health section adds a **Manage catalog** button next to "View catalog". The empty-state CTA is now **Add your first system** and opens the create dialog. It is gated on the `createSystem` contract instead of the global manage rule, so team creators see it too.
- New exports: `useCatalogEntryActions`, `catalogManageHref`, `resolveCatalogEntryActions`.
