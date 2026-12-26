---
"@checkstack/dashboards-common": major
"@checkstack/dashboards-backend": minor
"@checkstack/dashboards-frontend": minor
---

Pin dashboards below the triage list on Home instead of switching Home to one home dashboard. Each signed-in user pins any number of dashboards they can open, in their own order (Home section "Your dashboards"); Home shows no dashboard by default. Holders of `dashboards.home.manage` set the default pins for everyone who has not pinned their own ("Pin for everyone"), and a user can reset to them. Pin from Home, from a dashboard's **Pin** menu, or from the pin on a dashboard tile.

Data: the new tables `home_dashboard_pins` and `home_pin_lists` replace `home_dashboards`. The migration turns every saved home choice into the first pin of its scope (a user's choice also becomes that user's own list; the organization choice becomes the first default pin) and then drops `home_dashboards`. A deleted user's pins are removed. State lives in shared Postgres tables, so every pod reads the same pins.

BREAKING CHANGES:
- `getHomeDashboard`, `setMyHomeDashboard`, `resetMyHomeDashboard` and `setGlobalHomeDashboard` are removed from `dashboardsContract` (and their AI tools). Use `getHomePins`, `setMyHomePins({ dashboardIds })` (the complete ordered list), `resetMyHomePins` and `setGlobalHomePins({ dashboardIds })`.
- `HomeDashboardSchema`, `HomeDashboard`, `HomeDashboardSourceSchema` and `HomeDashboardSource` are removed from `@checkstack/dashboards-common`. Use `HomePinsSchema` / `HomePins` and `HomePinsSourceSchema` / `HomePinsSource` (`"user" | "global" | "none"`).
- Home's Dashboard view (`HomeViewSlot` extension `dashboards.home-view`, `/?view=dashboard`) and the built-in default home dashboard are removed; the dashboards plugin contributes the `pinned-dashboards` `HomeSectionSlot` section instead. The core widgets (Welcome, System health, Recent activity) stay placeable on any dashboard.
- `DashboardView`'s `home` variant and `titleBadge` prop are replaced by the read-only `pinned` variant.
