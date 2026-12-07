# Grafana (OSS and Grafana Cloud): information architecture and navigation

Researched 2026-12-07. Dates below are publication dates of the cited sources. Anything before 2026 is historical unless a current doc confirms it.

## 1. How did Grafana's navigation evolve, and what problem was each change meant to solve?

### Takeaway
Grafana has run one major IA redesign: the "topnav" / mega menu. It was a beta in 9.3 (Dec 2022) and became GA in 9.5 (2023). It was followed by smaller changes: a compact, dockable menu showing all levels (Dec 2023), Bookmarks (11.2, Aug 2024), Cloud's consolidation of observability apps under one "Observability" item (May 2025), and queryless "Drilldown" apps sitting beside raw-query "Explore". The stated driver every time was the same: Grafana grew from a visualization tool into a multi-tool observability platform, and the tools had become hard to find. The Nov 2026 UI refresh explicitly leaves navigation unchanged.

### Cited Findings
- **Pre-history (2015):** Grafana's own UX history admits that an early sidebar hid its menu behind the logo, and that the dashboard hierarchy was wrong. Navigation pain is long-standing. — [Grafana blog, "UX: the long road to the shortest path" (2015)](https://grafana.com/blog/2015/02/10/ux-the-long-road-to-the-shortest-path)
- **2021 prototype:** PR #41045, "Navigation: New NavBar designs behind feature toggle", split the navbar into sections for search, core apps, plugin apps and config/settings. This was an early version of separating core, plugins and admin. — [grafana/grafana PR #41045](https://github.com/grafana/grafana/pull/41045)
- **9.3 beta (Dec 2022), behind the `topnav` toggle:** a revamped menu "groups related tools together", updated page layouts add breadcrumbs and a sidebar, and a new header on every page includes dashboard search. — [Grafana blog, 9.3 new navigation](https://grafana.com/blog/grafana-9-3-feature-new-navigation-updates/?pg=blog)
- **9.3 stated problems:** Grafana had become an observability platform with many tools, which are only useful if users can find them and move between them. Two moments were named as most important:
  - **Onboarding,** where "Consistency is key".
  - **Incident response,** where users must jump between pages quickly.

  — [Grafana blog, 9.3](https://grafana.com/blog/grafana-9-3-feature-new-navigation-updates/?pg=blog)
- **9.5 GA:** The rationale was that added tools "must be easily discoverable and navigable to be truly helpful". The release shipped the grouped menu, a header with search on all pages, a command palette (create dashboard, go to an app or page) and breadcrumbs. — [What's new in v9.5](https://grafana.com/docs/grafana/next/whatsnew/whats-new-in-v9/whats-new-in-v9-5/)
- **Feedback discussion #58910 (opened Nov 17, 2022):** The opening post said Grafana pages had become inconsistent and hard to find. Its roadmap included a more accessible hamburger menu and a better side nav for features with many subpages. — [GitHub discussion #58910](https://github.com/grafana/grafana/discussions/58910)
- **The `topnav` toggle could still be used in 9.5.x and was removed in v10, so there was no opt-out after v10.** — [GitHub discussion #58910](https://github.com/grafana/grafana/discussions/58910)
- **Grafana 10 (GrafanaCon 2023 coverage):** Most navigation elements moved to the top ("Top Nav"), and breadcrumbs appear on every page. — [The New Stack, GrafanaCon 2023](https://thenewstack.io/grafanacon-2023-fewer-pain-points-promised-for-the-observability-tool/)
- **Dec 2023 navigation update:** The menu now "show[s] all levels of navigation items in a more compact design" for "a better overview". The update also improved docking and scrolling, restructured the menu and added new items. No reasons were given beyond the overview. — [What's new: Navigation updates, 2023-12-18](https://grafana.com/whats-new/2023-12-18-navigation-updates/)
- **Bookmarks (11.2, Aug 2024):** Users said it can be hard to find pages in the navigation, so a Bookmarks section was added at the top of the menu for favorite pages. Self-managed installs need the `pinNavItems` feature toggle. — [What's new: Navigation Bookmarks](https://grafana.com/whats-new/2024-08-23-navigation-bookmarks/); [What's new in v11.2](https://grafana.com/docs/grafana/latest/whatsnew/whats-new-in-v11-2/)
- **Cloud "Observability" consolidation (May 28, 2025):** App Observability, Frontend Observability, Kubernetes Monitoring, Infrastructure Monitoring, Cloud Provider Observability "and more" were grouped under a single "Observability" menu. The stated reasons:
  - "a simpler, more consistent experience across observability tools"
  - "faster access to relevant signals and workflows"
  - "a foundation for deeper, context-aware troubleshooting powered by Grafana's Knowledge Graph"

  — [What's new: Grafana Cloud Observability navigation changes](https://grafana.com/whats-new/2025-05-28-grafana-cloud-observability--navigation-changes/)
- **Explore apps to Drilldown apps (Feb 20, 2025):**
  - Explore Metrics, Logs, Traces and Profiles were renamed Metrics, Logs, Traces and Profiles Drilldown.
  - They are point-and-click, queryless experiences, separate from Explore. To write a custom query, you jump from a Drilldown app into Explore.

  — [Grafana blog, Drilldown apps](https://grafana.com/blog/2025/02/20/grafana-drilldown-apps-the-improved-queryless-experience-formerly-known-as-the-explore-apps); [Simplified exploration docs](https://grafana.com/docs/grafana/latest/visualizations/simplified-exploration.md)
- **Queryless launch:** The Explore apps were introduced as "a queryless experience for exploring metrics, logs, traces, and profiles", with Traces and Profiles in public preview at launch. — [Grafana blog, queryless Explore apps](https://grafana.com/blog/queryless-metrics-logs-traces-profiles/)
- **Product rationale for queryless:** meet users "where they are", from multi-line queries to no-code investigations. — [Grafana blog, Oct 2024](https://grafana.com/blog/2024/10/22/from-multi-line-queries-to-no-code-investigations-meeting-grafana-users-where-they-are)
- **Current Grafana Cloud main menu,** per the Grafana Cloud tour (undated page, fetched Dec 2026). The tour names these items in order:
  1. Dashboards
  2. Alerts & IRM: Alerting, Service center ("a unified view of services with operational context"), IRM (on-call, escalation, incidents), SLO and Labels
  3. Testing & synthetics: Synthetic Monitoring and k6
  4. Drilldown
  5. Explore
  6. AI & machine learning: forecasting, anomaly and outlier detection, automatic investigations
  7. Adaptive Telemetry
  8. Cost Management and Billing

  — [Grafana Cloud tour: explore platform components](https://grafana.com/docs/learning-paths/grafana-cloud-tour/explore-platform-components/)
- **Nov 12, 2026 UI refresh:** It is "a visual refresh, not a redesign", and "Existing navigation stays the same", with "no breaking changes for plugins". It covers new themes, fewer component variants, and new type, borders and shadows. The stated problems were design debt causing "inconsistent and sometimes conflicting visual cues, workflows, and GUIs", and UI areas competing for attention. It is in public preview behind `grafana.visualDesignRefresh`. — [Grafana blog, early look at UI refresh](https://grafana.com/blog/an-early-look-at-the-grafana-ui-refresh-building-a-clearer-more-consistent-user-experience)
- **May 2026 dashboard sidebar change:** The dock/undock control moved into the sidebar header, and a back button was added. This applies to the dashboard-editing sidebar, not the main menu. — [What's new: Sidebar and toolbar improvements, 2026-05-05](https://grafana.com/whats-new/2026-05-05-sidebar-and-toolbar-improvements-for-the-new-dashboard-experience/)

### Inferences
- Each change answered the same complaint: things are hard to find. The responses added layers in this order:
  1. Grouping
  2. Showing all levels at once
  3. User-curated shortcuts (Bookmarks)
  4. Consolidating product-level apps under one domain parent ("Observability")

  That Bookmarks was needed after the redesign suggests the grouped tree alone did not fix findability.
- The Cloud top level is now a mix of three kinds of item:
  - Tools: Dashboards, Explore, Drilldown
  - Domains or jobs: Alerts & IRM, Testing & synthetics, Observability, AI & ML
  - Business/admin: Cost Management, Adaptive Telemetry

  It is not one consistent axis.

### Gaps
- I found no Grafana source explaining the Dec 2023 restructuring in detail (which items moved where).
- The exact current OSS top-level list (Home, Bookmarks, Starred, Dashboards, Explore, Drilldown, Alerting, Connections, Administration) was not confirmed by a fetched 2026 doc. The Cloud tour omits Home, Bookmarks, Connections, Administration and Observability, likely because it is a partial tour.
- I could not confirm whether the 11.x or 12.x releases made any further main-menu structure change beyond Bookmarks.

## 2. How do plugins/apps contribute nav entries, how does Grafana handle sprawl, and how is admin separated?

### Takeaway
App plugins land by default in a catch-all "More apps" section. Admins, not plugin authors, can relocate a whole app or individual pages into core sections through server config. The Saga design system governs depth: the mega menu holds levels 1-3, page tabs hold level 4, and inline elements hold level 5 and deeper. Saga also has rules such as "don't place cloud applications at level 1" and "every entry needs a landing page". Admin is a separate config/Administration subtree, traced back to the 2021 navbar split.

### Cited Findings
- By default, "Grafana app plugins and their pages appear under the 'More apps' section." Admins move a whole app with `[navigation.app_sections]` (`<pluginId> = <sectionId> <sortWeight>`, e.g. `org-example-app = explore 100`). They move single pages with `[navigation.app_standalone_pages]` (`/a/org-example-app/monitoring-page = alerting 50`). — [Customize the navigation bar](https://grafana.com/docs/grafana/latest/administration/plugin-management/customize-nav-bar/); [Configure Grafana](https://grafana.com/docs/grafana/latest/setup-grafana/configure-grafana/)
- User complaint (May 2023): custom app links were hidden under "Apps". Staff pointed to `navigation.app_sections`, and a user proposed a plugin.json option for choosing placement. — [GitHub discussion #58910](https://github.com/grafana/grafana/discussions/58910)
- Saga: the mega menu is "the primary navigation for all of Grafana, including core, plugins and other apps". It has three states: opened (overlay), closed, and docked (content reflows). — [Saga navigation pattern](https://grafana.com/developers/saga/patterns/navigation/)
- Saga depth model: levels 1-3 are in the mega menu, level 4 is page tabs, and level 5+ is inline elements (headings, steppers). Tabs must not be nested for deeper levels. — [Saga navigation pattern](https://grafana.com/developers/saga/patterns/navigation/)
- Saga rules for menu entries:
  - Give every overview or category item a landing page.
  - Give every entry a page, so breadcrumbs stay consistent.
  - Put icons only on level-1 items.
  - Use sentence case and noun page titles.
  - "Consider how many pages you place in the menu."
  - Don't redirect to cover a missing landing page.
  - "Don't place cloud applications at level 1."
  - No external links.

  — [Saga navigation pattern](https://grafana.com/developers/saga/patterns/navigation/)
- Saga breadcrumbs represent IA hierarchy, not history, are generated automatically and appear on every page. "Don't override breadcrumbs to reflect browsing history." — [Saga navigation pattern](https://grafana.com/developers/saga/patterns/navigation/)
- **"Return to previous":** a separate component for cross-IA jumps. Examples: an SLO config that creates alert rules, or a cloud app that creates dashboards. Grafana gives two reasons for adding it:
  - The context switch is hard to recover from.
  - Breadcrumbs can't serve as "back", and the browser Back button "is inconsistent and many users ignore it".

  — [Saga navigation pattern](https://grafana.com/developers/saga/patterns/navigation/)
- The 2021 prototype separated search, core apps, plugin apps and config/settings into distinct navbar sections. This is the origin of the core/plugin/admin split. — [grafana/grafana PR #41045](https://github.com/grafana/grafana/pull/41045)
- Cloud places product apps under domain parents: SLO, IRM and Service center under Alerts & IRM, and Synthetic Monitoring and k6 under Testing & synthetics. — [Grafana Cloud tour](https://grafana.com/docs/learning-paths/grafana-cloud-tour/explore-platform-components/)
- The LDAP browser went missing in the new nav (Dec 2022). Staff called it unintentional (issue #60052). This shows how admin pages can drop out during a restructure. — [GitHub discussion #58910](https://github.com/grafana/grafana/discussions/58910)

### Inferences
- Grafana's sprawl control comes from three things:
  - a quarantine bucket ("More apps") by default
  - operator-side relocation instead of plugin self-placement
  - design-system rules on depth, landing pages and level-1 restraint

  Placement is not schema-driven at registration time in OSS: an admin has to hand-edit the ini file to integrate a third-party app properly. That cost is a likely reason users found apps "hidden".
- The "Return to previous" pattern is a direct consequence of a plugin-composed IA: features owned by different apps create objects in other apps' areas.

### Gaps
- I did not fetch the plugin developer docs for `plugin.json` `includes` / `addToNav` / `defaultNav`, or the plugin "extensions" (UI extension points/links). I could not confirm whether plugins can now declare a target section themselves.
- I found no Grafana doc listing all valid section IDs for `app_sections`; the customize-nav doc names only `dashboards`, `explore` and `alerting`.

## 3. Is Grafana tool-centric or entity-centric? How does it handle the "service" entity?

### Takeaway
Historically and in OSS, Grafana is tool-centric: Dashboards, Explore, Alerting and Drilldown are each a signal or tool. Grafana Cloud has been adding an entity-centric layer on top, mainly the Knowledge Graph (formerly Asserts). It provides an Entity catalog ("the primary entry point for monitoring"), an Entity graph and an RCA workbench. A Knowledge-Graph-backed services catalog in Application Observability has per-service tabs for Overview, Metrics, Logs, Traces, Profiles, Quality report and Properties. The result is hybrid: entity views live inside an "Observability" item and a "Service center" under Alerts & IRM, beside, not replacing, the tool items.

### Cited Findings
- Asserts is becoming the Knowledge Graph and is included in every Grafana Cloud stack. The entity catalog is reached via Observability > Entity catalog, and the RCA workbench via Observability > RCA workbench. — [Knowledge graph introduction](https://grafana.com/docs/grafana-cloud/knowledge-graph/introduction/)
- The Knowledge Graph is "built on entities, context-sensitive dashboards, and insights":
  - Entities include services, pods, nodes, databases, infrastructure and frontend apps, each with properties and relationships.
  - Clicking an entity opens dashboards suited to its type.
  - The entity catalog is "the primary entry point for monitoring", showing health, insights and key metrics.

  — [Knowledge graph introduction](https://grafana.com/docs/grafana-cloud/knowledge-graph/introduction/)
- Classic Application Observability has a service inventory page that lists services sending traces. It links to a per-service overview (RED metrics, inbound/outbound neighbors, operations) and a service map, and flags uninstrumented services. — [App Observability inventory](https://grafana.com/docs/grafana-cloud/monitor-applications/application-observability/manual/inventory/); [Service overview](https://grafana.com/docs/grafana-cloud/monitor-applications/application-observability/manual/service/)
- The newer Knowledge-Graph version has a services catalog at Observability > Application, with Performance and Instrumentation-quality views. A service detail page has tabs for Service overview, Metrics, Logs, Traces, Profiles, Quality report and Properties. — [App Observability (KG) services](https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-applications/application-observability-kg/services/); [Service detail](https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-applications/application-observability-kg/service-detail/)
- The May 2025 nav consolidation was explicitly framed as "a foundation for deeper, context-aware troubleshooting powered by Grafana's Knowledge Graph". — [What's new, 2025-05-28](https://grafana.com/whats-new/2025-05-28-grafana-cloud-observability--navigation-changes/)
- "Service center", described as "a unified view of services with operational context", sits under Alerts & IRM. — [Grafana Cloud tour](https://grafana.com/docs/learning-paths/grafana-cloud-tour/explore-platform-components/)
- Grafana Assistant can analyze entities in the RCA workbench to suggest root-cause hypotheses, and has a "Knowledge Graph mode". — [Use Knowledge Graph mode (Assistant)](https://grafana.com/docs/grafana-cloud/machine-learning/assistant/guides/knowledge-graph/)

### Inferences
- Grafana now has at least three overlapping "list of services" surfaces in Cloud: the Entity catalog, the App Observability services catalog/inventory and the Service center. This is a symptom of entity views arriving per-product, not as one shared spine.
- The per-service tab set (Overview / Metrics / Logs / Traces / Profiles / ...) is the clearest entity-centric pattern to study. It pivots tool views under an entity, which matches Saga's "level 4 = tabs" rule.

### Gaps
- I could not confirm whether the classic App Observability inventory still exists alongside the KG version as of Dec 2026; both doc trees are live.
- I could not confirm how Service center relates to the Entity catalog, or whether they share data.

## 4. What do users complain about (finding things, depth, sections, breadcrumbs, search)?

### Takeaway
The complaints cluster into six themes:
- more clicks after the 9.x redesign
- losing the always-visible icon rail (later answered by docking)
- moved or missing items (import, LDAP, apps under "Apps")
- an ever-growing, deeper sidebar that buries basics like Dashboards and Alerts
- constant UI/product churn forcing relearning
- product sprawl

I found few complaints aimed at the command palette itself.

### Cited Findings
- **Extra clicks and lost vertical space:** one user rolled back, saying the topnav "undermines UX without solving issues of the old one" (Apr 2023). Another counted importing a dashboard at four clicks versus one hover and one click before. Staff acknowledged "too many clicks" as a theme and announced research (May 31, 2023). — [GitHub discussion #58910](https://github.com/grafana/grafana/discussions/58910)
- **Loss of the icon sidebar:** users asked for the left icon nav back and an always-visible menu. Staff said the menu was the most common complaint, and that a pinned option was under evaluation (May 2023). Docking later shipped (Dec 2023). — [GitHub discussion #58910](https://github.com/grafana/grafana/discussions/58910); [Navigation updates 2023-12-18](https://grafana.com/whats-new/2023-12-18-navigation-updates/)
- **Missing or moved items:** the LDAP browser was missing, and Import was hard to find, so staff added it to the "+" menu in 9.5. Switching organizations was confusing (it only changed the org number) and was fixed to redirect to root. — [GitHub discussion #58910](https://github.com/grafana/grafana/discussions/58910)
- **Header height:** users wanted to collapse the new header. Staff pointed to kiosk mode (`kiosk=tv` hides the top search bar) rather than a config option. — [GitHub discussion #58910](https://github.com/grafana/grafana/discussions/58910)
- **Rollout:** users criticized launching before gathering feedback. Staff said feedback had been gathered from 9.3 behind the flag. — [GitHub discussion #58910](https://github.com/grafana/grafana/discussions/58910)
- **Grafana's own admission:** "Users said it can be hard to find the pages you are looking for in the navigation" was the reason for Bookmarks (Aug 2024). — [What's new: Navigation Bookmarks](https://grafana.com/whats-new/2024-08-23-navigation-bookmarks/)
- **HN, "I can't recommend Grafana anymore" (Nov 15, 2025, 245 points):**
  - User plqbfbv: the sidebar once had the 4-5 most important links but now has about ten menus with nested submenus. They can't find Dashboards or Alerts quickly and lack time to relearn the UI during an outage.
  - User prymitive: every major release moves things around.
  - Others: too many products just for logging.
  - Counterpoints: dashboards themselves are pleasant, and migrations worked.

  — [Hacker News item 45934940](https://news.ycombinator.com/item?id=45934940); Korean mirror: [GeekNews](https://news.hada.io/topic?id=24399)
- **The linked article (Nov 2025):** it complains mainly about product churn, for example OnCall deprecated and Agent/Agent Flow deprecated "within 2-3 years of their creation". The author has to "re-structure the monitoring stack every year", and found it "incredibly difficult" to locate Cloud ingestion endpoints after they moved. — [Henrik Gerdes, "I can't recommend Grafana anymore"](https://henrikgerdes.me/blog/2025-11-grafana-mess/)
- **PeerSpot reviewers:** features are complicated and not intuitive, and buttons are hard to find in the dashboard interface. — [PeerSpot: what needs improvement with Grafana](https://www.peerspot.com/questions/what-needs-improvement-with-grafana)
- **Community frustration with docs across all products (forum thread title):** "Why does Grafana's (all products) documentation suck so much?" — [community.grafana.com thread](https://community.grafana.com/t/why-does-grafanas-all-products-documentation-suck-so-much-serious-question/146487)
- **Search / command palette:** ⌘K / Ctrl+K "search[es] all of Grafana and initiate[s] key actions". It finds dashboards, folders and pages, and can create dashboards and alert rules, switch theme and run Sift investigations. — [Grafana search docs](https://grafana.com/docs/grafana/latest/search/)

### Inferences
- The most damaging complaint for a monitoring tool is "can't find Dashboards or Alerts quickly during an outage". It ties directly to the incident-response moment Grafana itself named as a design goal in 2022.
- Churn compounds IA problems: users who visit rarely meet a different menu each time. Even a good IA loses value if it is reshuffled every release.

### Gaps
- I did not retrieve Reddit r/grafana threads; searches returned no Reddit results. I found no community.grafana.com thread specifically about the mega menu.
- I found no user complaints specifically about breadcrumbs or about the command palette's quality or ranking.
- I found no published Grafana usability-study results (staff announced a "too many clicks" study in May 2023, but no outcome was found).

## 5. Concrete techniques to borrow or avoid (for Checkstack)

### Takeaway
Worth borrowing:
- Saga's explicit depth budget (menu levels 1-3, tabs for level 4, inline below)
- landing pages for every group
- breadcrumbs that show hierarchy, plus a separate "Return to previous" for cross-area jumps
- a dockable menu
- user Bookmarks
- an action-capable ⌘K palette
- domain groupings that absorb plugin apps
- an entity detail page with per-signal tabs

Worth avoiding:
- a catch-all "More apps" bucket that requires manual ini edits
- several parallel "service list" surfaces
- mixing tool, domain and business axes at level 1
- frequent reshuffles
- removing an always-visible rail without a pin option

### Cited Findings
- **Depth budget and landing pages:** Saga's levels 1-3 (menu), level 4 (tabs), 5+ (inline); every category needs a landing page; never redirect to cover a missing one. — [Saga navigation pattern](https://grafana.com/developers/saga/patterns/navigation/)
- **Hierarchy vs history split:** breadcrumbs are never history. "Return to previous" restores context after cross-area links, e.g. SLO creating alert rules. — [Saga navigation pattern](https://grafana.com/developers/saga/patterns/navigation/)
- **Docked vs overlay mega menu:** this answered the "always-visible nav" demand. — [Saga](https://grafana.com/developers/saga/patterns/navigation/); [GitHub discussion #58910](https://github.com/grafana/grafana/discussions/58910); [Navigation updates 2023-12-18](https://grafana.com/whats-new/2023-12-18-navigation-updates/)
- **Bookmarks:** added at the top of the nav as a findability safety valve. — [Navigation Bookmarks](https://grafana.com/whats-new/2024-08-23-navigation-bookmarks/)
- **Command palette for navigation plus create actions:** — [Grafana search docs](https://grafana.com/docs/grafana/latest/search/)
- **Domain grouping of product apps:** SLO, IRM and Service center under Alerts & IRM; Synthetics and k6 under Testing & synthetics; observability apps under Observability. — [Grafana Cloud tour](https://grafana.com/docs/learning-paths/grafana-cloud-tour/explore-platform-components/); [What's new 2025-05-28](https://grafana.com/whats-new/2025-05-28-grafana-cloud-observability--navigation-changes/)
- **Two-mode exploration:** queryless Drilldown beside expert Explore, with a hand-off from Drilldown into Explore. — [Simplified exploration docs](https://grafana.com/docs/grafana/latest/visualizations/simplified-exploration.md)
- **Entity detail with signal tabs:** Overview, Metrics, Logs, Traces, Profiles, Quality report and Properties. — [App Observability KG service detail](https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-applications/application-observability-kg/service-detail/)
- **Anti-pattern, "More apps" default bucket plus operator ini relocation:** — [Customize nav bar](https://grafana.com/docs/grafana/latest/administration/plugin-management/customize-nav-bar/); complaint in [GitHub discussion #58910](https://github.com/grafana/grafana/discussions/58910)
- **Anti-pattern, sidebar growth and churn:** a sidebar that grew from 4-5 links to about 10 nested menus, and relearning after every release. — [HN 45934940](https://news.ycombinator.com/item?id=45934940)
- **Anti-pattern, a header that eats vertical space:** NOC/TV screens needed kiosk-mode workarounds. — [GitHub discussion #58910](https://github.com/grafana/grafana/discussions/58910)

### Inferences (applied to Checkstack's ~32-item grouped sidebar)
- **Adopt a depth budget.** Use about 6-8 level-1 groups with icons. Plugin pages go at level 2-3 under a domain group, and per-object sub-areas become tabs (level 4). This directly limits the "10 menus with nested submenus" failure.
- **Let plugins declare their target group in their own registration** (Checkstack already uses extension points). This is better than Grafana's catch-all bucket plus admin ini relocation. Keep a fallback group, but treat landing there as a lint/CI warning.
- **Pick one spine for "the thing being monitored".** Checkstack's System catalog should be the single entity list. Health checks, SLOs, incidents, dependency map and streams appear as tabs on a system page, as well as global tool lists. Don't repeat Grafana's three overlapping service lists.
- **Keep admin (teams, secrets, GitOps, integrations, queue/cache) in one separate Administration subtree.** Grafana's 2021 core/plugins/config split shows this is durable. Make sure that restructures don't silently drop admin pages (the LDAP regression).
- **Ship these from day one,** since Grafana added each only after complaints:
  - bookmarks or pinning
  - a docked/collapsible rail
  - "return to previous" for flows that create objects in another area (e.g. an SLO wizard creating a health check or automation)
  - an action-capable ⌘K palette
- **Avoid reshuffling after launch.** Grafana's churn is itself a top complaint, so invest in getting the IA right once and keep labels stable.

### Gaps
- I found no quantitative data (click-through, time-to-find) from Grafana on whether the mega menu, Bookmarks or Observability consolidation measurably improved findability.
- I did not find any third-party UX case study (e.g. Nielsen-style) specifically on Grafana's navigation.
