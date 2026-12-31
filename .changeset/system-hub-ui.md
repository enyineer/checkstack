---
"@checkstack/catalog-common": major
"@checkstack/catalog-frontend": minor
"@checkstack/catalog-backend": patch
"@checkstack/dashboard-frontend": patch
"@checkstack/triage-frontend": minor
---

System hub page and Systems landing (Porcelain P5b).

- New system page at `/systems/:systemId` and `/systems/:systemId/:tab`: status banner driven by `triage.getIssues` (falls back to `catalog.getSystemSituation`), primary action and header overflow menu from `SystemActionsSlot`, tabs from `SystemTabsSlot` / `SystemTabSectionsSlot` with counts and problem counts, Overview cards from `SystemOverviewCardsSlot`, Settings tab (About, contacts, links, groups, ownership and access, notifications, `SystemSettingsSectionsSlot`, danger zone) and a right rail (owners and contacts, `SystemRailSectionsSlot`, dependents, recent changes). The page declares the system as its page subject, so "Ask about this system" opens the Assistant panel with it in context.
- `/systems` is now a worst-first Systems table with a preview drawer (`?preview=`) and a Grouped view (`?view=grouped`). New Groups (`/systems/groups`) and Environments (`/systems/environments`) pages.
- `SystemDetailsTopSlot` and `SystemEditorSlot` are no longer rendered; `SystemDetailsSlot` and `SystemMetaSlot` still render (Overview / Settings) for one release.
- `triage-frontend` exports `AcknowledgeButton` and `acknowledgementText` for the banner.

BREAKING CHANGES:
- the `catalog.config` route (`/systems/config`) is removed. Management is a mode of the landing page: `/systems?configure=1` (`&action=create` opens the create dialog). `catalogRoutes.routes.config` no longer exists; use the new `catalogConfigureHref({ create })`. Old URLs redirect through the new `catalogLegacyRedirects` (`/catalog/config`, `/systems/config` with `?tab=` / `?action=`, the per-system incident and maintenance history pages). `catalogRoutes` gains `groups`, `environments` and `systemTab`.
