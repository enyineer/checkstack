---
"@checkstack/frontend-api": major
"@checkstack/frontend": minor
"@checkstack/announcement-frontend": patch
"@checkstack/announcement-common": patch
---

Home is one page instead of two views. It stacks every `HomeSectionSlot` section the visitor may see, ordered by `order`: what needs attention first (triage, order 0), then the dashboards the user pinned (order 100). Announcements set to show on the dashboard now appear as cards at the top of Home, and stay available as a dashboard widget.

BREAKING CHANGES:
- `HomeViewSlot`, `HomeViewMetadata` and `HomeViewContext` are removed from `@checkstack/frontend-api`, and with them the "Triage | Dashboard" switch and `?view=`. Contribute a `HomeSectionSlot` section (`{ id, order?, accessRule? }`) instead.
