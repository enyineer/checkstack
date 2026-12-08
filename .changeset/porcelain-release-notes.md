---
"@checkstack/frontend": minor
---

Porcelain redesign: Checkstack has a new look and a new navigation.

BREAKING CHANGES:

- The interface is redesigned in place: a flat, token-based visual language (`@checkstack/ui` 2.0.0), a new sidebar (Home, Systems, Monitors, Incidents, Explore, Automations, with Settings pinned at the bottom), a top bar with search, the environment picker, the Assistant and notifications, and breadcrumbs on every page. There is no switch back to the old interface.
- Pages moved to flat-noun URLs (`/systems`, `/health-checks`, `/incidents`, `/settings/...`). Every old URL redirects to its new location, so bookmarks and links in notifications keep working, with one redirect hop.
- All configuration lives under Settings, grouped as Personal, Organization and Platform.
- Each system has its own page with tabs (Overview, Checks, SLOs, Incidents, Signals, Dependencies, Dashboards, Settings); the old system detail page and its editor dialogs are gone.

Where things moved: see [Navigation changes](https://enyineer.github.io/checkstack/user-guide/reference/navigation-changes/) and the "Upgrading to the redesigned navigation" section of [Upgrading](https://enyineer.github.io/checkstack/user-guide/installation/upgrading/). Plugin authors: see [Information architecture](https://enyineer.github.io/checkstack/developer-guide/frontend/information-architecture/) and [IA migration](https://enyineer.github.io/checkstack/developer-guide/frontend/ia-migration/).
