# Incident-response and status-page tools: information architecture and navigation

Scope: PagerDuty, incident.io, Better Stack, Atlassian Statuspage, and briefly Rootly, FireHydrant, Uptime Kuma, Gatus and OpenStatus. Research date: 2026-12-07. Most critical sources about PagerDuty are competitor marketing (incident.io, Rootly), and these are flagged inline. No Reddit or Hacker News threads came up in searches, so first-hand community sentiment is thin (see Gaps).

## 1. How each tool's home page works (incident list, "my work", on-call, triage)

### Takeaway
Across 2025-2026, the market moved from "the incident list is home" toward a personal home page: "my tasks / my incidents / my on-call" plus a toggle to widen the scope to the whole org. PagerDuty (Operations Cloud Landing Page, GA June 2026), incident.io (My Tasks home, July-August 2026) and Rootly ("My Incidents" toggle, 2023) all made this move. The incident list itself stays a separate, filterable queue with "Assigned to me / My teams / All" scope buttons.

### Cited Findings
**PagerDuty**
- Historical (Oct 1, 2020): PagerDuty's navigation refresh cut the top-level menu to five items: Incidents, Services, People, Analytics, Status. It added global search, a "What's New" icon, and moved profile, subscription and support items to a right-side menu. PagerDuty said its "legacy navigation system hindered user efficiency and feature discoverability", and that it grew from an on-call tool into a platform. The redesign drew on A/B tests, interviews, surveys and card sorting. — [Plushcap mirror of PagerDuty blog](https://www.plushcap.com/content/pagerduty/blog/pagerduty-refreshing-pagerdutys-navigation-for-increased-efficiency-and-simplification); original [PagerDuty blog](https://www.pagerduty.com/?p=64719)
- Operations Cloud Landing Page: Early Access for all customers on Nov 3, 2025, then GA on June 25, 2026 for Essential, Plus and Ultimate plans. PagerDuty calls it "a command center" that shows active incidents, on-call schedules and quick actions in one view. — [PagerDuty release notes](https://docs.pagerduty.com/get-started/release-notes)
- Nov 3, 2026, for PD Reliability Platform customers: "Consolidated settings" bring configuration and admin settings into one place. A new nav gives quicker access to key capabilities. A "PD Reliability Console" combines incidents, on-call and teams in one view. — [PagerDuty release notes](https://docs.pagerduty.com/get-started/release-notes)
- New Incidents page, rolling out from Nov 13, 2026 ("cleaner design and better bulk actions"). — [PagerDuty release notes](https://docs.pagerduty.com/get-started/release-notes)
  - Scope buttons are **Assigned to me / My teams / All**, plus a time-range dropdown. The status filter defaults to Triggered + Acknowledged. — [PagerDuty docs: Navigate the Incidents page](https://docs.pagerduty.com/incident-management/incidents/navigate-incidents-page)
  - Status *tabs* were replaced with a multi-select status filter shown as removable chips. There are now "Incidents" and "Recent Activity" tabs. — [same](https://docs.pagerduty.com/incident-management/incidents/navigate-incidents-page)
  - The page was decluttered. Removed: the All Teams dropdown, the setup banner, the Show Details expander, count panels, **on-call widgets**, and the "Next Steps" / "Optimize Your Account" widgets. **Responder requests now appear pinned at the top with Accept/Decline.** — [same](https://docs.pagerduty.com/incident-management/incidents/navigate-incidents-page)
  - Bulk action bar: Acknowledge, Resolve, Reassign, Responders, Run (single), Merge, Snooze, Priority, Note. The Note action can also change status. — [same](https://docs.pagerduty.com/incident-management/incidents/navigate-incidents-page)
  - Previous behaviour: high-urgency incidents were always sorted above low-urgency, even after acknowledgment. — [same](https://docs.pagerduty.com/incident-management/incidents/navigate-incidents-page)
- Operations Console, the AIOps responder grid: configurable columns (standard, alert and custom fields, up to 10 custom fields), drag-to-reorder, and sort by up to 3 columns. "Only incidents on AIOps services will display in the Operations Console", so it is a separate, plan-gated surface alongside the Incidents page. — [PagerDuty Operations Console docs](https://support.pagerduty.com/main/docs/operations-console)
- Incident Pinning (pin up to 5 incidents that survive sort, filter and refresh) went GA in the Operations Console on Oct 19, 2026. Service Health Visualization (a live blast-radius view across services) went GA on Mar 30, 2026. — [PagerDuty release notes](https://docs.pagerduty.com/get-started/release-notes)
- Historical (2022): the redesigned mobile app put open incidents and on-call shifts at the top of the home screen. — [PagerDuty blog (mobile)](https://www.pagerduty.com/?p=77078)

**incident.io**
- New navigation: opt-in trial from July 15, 2026, with all users moved over "later in August". Changes:
  - Tabs are gone. Each product (**Response**, **On-call**) has its own expanded left nav.
  - Alert Routing moved from Settings into On-call. Incidents and post-incident work (post-mortems) moved into Response.
  - **The home page timeline was replaced with "My Tasks"**: outstanding on-call readiness violations, upcoming follow-ups and vacation conflicts.
  - The home page can show a saved view of incidents *or* alerts.
  - Breadcrumbs and a "recently visited" section were added, along with a cmd+k menu.
  — [incident.io changelog: Upcoming navigation changes](https://incident.io/changelog/upcoming-navigation-changes)
- Teams experience (Sep 10, 2025): each team page shows its incidents, alerts, escalations, schedules, post-incident tasks, who is on-call now, holidays and cover requests, and links to catalog resources it owns. Teams can be pinned in the left sidebar. The homepage "was refreshed to focus on you rather than duplicate team filtering". It shows incidents you lead or join (or all org incidents), plus your upcoming on-call shifts, follow-up violations and cover requests. — [incident.io changelog: Teams experience](https://incident.io/changelog/new-and-improved-teams-experience)
- Triage: incidents can start in a "triage" state. The triage message (accept or decline the incident) is pinned in the incident channel (Jan 2024). — [incident.io changelog: January backlog crush](https://incident.io/changelog/backlog-crush-jan-24)
- Alerts are first-class objects: the alert detail page has a timeline showing how the alert was routed. — [incident.io changelog: alert timeline](https://incident.io/changelog/alert-timeline); see also [Inspect alerts](https://incident.io/changelog/inspect-alerts-for-better-incident-management)

**Rootly**
- Historical (Nov 24, 2023, updated May 2024): the home dashboard shows active incidents as severity-coloured tiles, with a **"My Incidents" toggle** between all incidents and the ones you are involved in. It also shows Incident Insights (busiest days, average resolution time month over month) and quick links. Trial accounts get a simplified setup-focused version. — [Rootly changelog: home dashboard](https://rootly.com/changelog/2023-11-24-the-new-and-improved-home-dashboard)

**Better Stack**
- The docs split the product into top-level areas: Uptime, Telemetry, Errors, AI SRE. Inside Uptime, on-call, incident response, status pages and reporting are separate sections. — [Better Stack Uptime docs](https://betterstack.com/docs/uptime/start/); [Better Stack docs home](https://betterstack.com/docs/getting-started/welcome/)
- A third-party UI teardown describes a narrow product-switcher icon rail plus a second sidebar listing incidents, on-call, escalation policies, monitors, heartbeats, status pages, integrations and reporting. This is not official documentation. — [SaaSFrame: Better Stack Monitors](https://www.saasframe.io/examples/better-stack-monitors)

**Atlassian Statuspage**
- The admin dashboard (manage.statuspage.io) moved to the Atlassian top nav (apps, help, profile) plus a side nav for the page's sections. **Logins now land directly on the Incidents page instead of the old "dashboard" page** (community post, ~2022). — [Atlassian Community: Statuspage's updated navigation](https://community.atlassian.com/forums/Statuspage-articles/Introducing-Statuspage-s-updated-navigation/ba-p/2127181)

### Inferences
- Two home patterns now sit side by side:
  - **Personal home**: my tasks, my incidents, my shifts, cover requests, plus recently visited (incident.io, PagerDuty landing page, Rootly).
  - **Queue as home**: Statuspage and the legacy PagerDuty Incidents page.
  The newer designs put the triage queue *one click away*, as a saved view the user can pin to home (incident.io lets home show a saved incidents *or* alerts view). That is close to Checkstack's "Triage inbox as home" option, but made configurable.
- PagerDuty removed on-call widgets and counts from the Incidents page while adding a separate landing page and console that carry them. That is a clean split between a dense working list and a summary/home page. The pinned Accept/Decline for responder requests is a "requests to me first" pattern at the top of the queue.
- incident.io moving Alert Routing *out of Settings into On-call* shows a principle: configuration that responders tweak routinely belongs next to the operational area it affects, not in a global Settings bin.

### Gaps
- No screenshots or official docs of PagerDuty's Nov 2026 "new nav" item list. Only the release-note summary was found.
- Better Stack's live app navigation is described only by a third-party teardown. Official docs don't describe the app chrome.
- Statuspage navigation post date (~2022) was inferred from the community URL. The page body did not render.

## 2. How configuration is separated from response (role or mode splits)

### Takeaway
No tool studied uses an explicit "Operate / Build / Admin" mode switch. The common pattern is **product areas (Response, On-call, Status pages, Catalog) in the left nav**, with a single searchable **Settings** area for admin. The 2026 trend is to *consolidate* settings into one searchable place (PagerDuty Nov 2026, incident.io July 2026) while moving responder-relevant config (alert routing) into the operational area.

### Cited Findings
- incident.io: Settings moved from behind the organization-name menu into the left nav. It was regrouped and reordered, gained **a search bar**, and **personal settings (on-call notifications) moved to the top** of Settings. — [incident.io changelog](https://incident.io/changelog/upcoming-navigation-changes)
- incident.io: Alert Routing moved from Settings to On-call, which the changelog says reflects how users already work with alert sources and routes. — [incident.io changelog](https://incident.io/changelog/upcoming-navigation-changes)
- PagerDuty (Nov 3, 2026): "Consolidated settings" bring configuration and admin settings together, alongside a new nav and a combined Reliability Console. AI Settings got its own left menu (AI agents & features / Access / Usage analytics) on Oct 20, 2026. — [PagerDuty release notes](https://docs.pagerduty.com/get-started/release-notes)
- PagerDuty 2020: profile, account subscription and support items went to a right-side menu, separate from the five operational top-level items. — [Plushcap mirror of PagerDuty blog](https://www.plushcap.com/content/pagerduty/blog/pagerduty-refreshing-pagerdutys-navigation-for-increased-efficiency-and-simplification)
- Statuspage has a hard split between an **admin "manage" portal** (manage.statuspage.io, for team members who create incidents and change component state) and the **public page** subscribers see. Components can be updated manually, by integration, by API or by email automation, and updated without an incident. — [Statuspage: Learn how Statuspage works](https://support.atlassian.com/statuspage/docs/learn-how-statuspage-works/); [Statuspage: components](https://support.atlassian.com/statuspage/docs/show-service-status-with-components/); [Statuspage: get started](https://support.atlassian.com/statuspage/docs/get-started-as-a-new-user/)
- Statuspage also offered an opt-in "new simplified Statuspage management interface". — [Atlassian Community discussion](https://community.atlassian.com/forums/discussion/1192176/opt-in-to-use-the-new-simplified-statuspage-management-interface)
- FireHydrant moved its nav to the top of the screen to make Incidents, Runbooks and Catalog easier to reach (beta toggle under Beta Features; undated). Its Command Center redesign aimed at "feature parity with our Slack app" in the web UI. — [FireHydrant changelog: new incident navigation](https://firehydrant.com/changelog/new-incident-navigation-and-functionality-tiers/); [FireHydrant blog: redesigned incident response](https://firehydrant.com/blog/redesigned-and-redundant-incident-response/)
- FireHydrant's catalog can be managed from the web, the API or Terraform (config-as-code next to the UI). — [FireHydrant docs](https://docs.firehydrant.com/docs)
- Self-hosted end: Gatus is config-first (YAML, changes need a redeploy) and its status page is effectively the dashboard. Uptime Kuma is configured entirely through a web UI with live WebSocket updates. OpenStatus is API-first and status-page-centric. — [Bitdoze: Uptime Kuma vs Gatus](https://www.bitdoze.com/uptime-kuma-vs-gatus/); [selfhosting.sh comparison](https://selfhosting-sh.pages.dev/compare/uptime-kuma-vs-gatus/); [OpenAlternative: OpenStatus](https://openalternative.co/alternatives/openstatus)

### Inferences
- The evidence favours **product-area grouping plus one searchable Settings** over a modal Operate/Build/Admin switch. Both market leaders converged on this in 2026. A mode switch would be novel in this category, and no evidence was found that it helps or hurts.
- "Personal settings first" in Settings, and moving routing into On-call, suggest sorting config by *who touches it how often*. Responder-frequent config sits next to operations. Rare, org-wide admin goes in Settings.
- Statuspage's split between the private manage portal and the public page is the established mental model for status pages. Checkstack's status-page editor maps naturally to a "manage" surface, with the public page as a separate rendering.

### Gaps
- No source evaluates role-based nav (for example, hiding config from responder-only seats) in these tools, beyond incident.io's separate "on-call or response seat" status on members. — [incident.io changelog: Teams experience](https://incident.io/changelog/new-and-improved-teams-experience)
- PagerDuty Event Orchestration's place in the nav (Automation vs AIOps vs Services) was not confirmed from docs.

## 3. Treatment of the service/catalog entity and cross-linking to monitoring signals

### Takeaway
The catalog is becoming the **routing and context backbone**:
- In incident.io, alerts map to services, services to teams, and teams to schedules, and catalog entries show their incidents.
- PagerDuty keeps technical services (Service Directory) separate from **business services** that model business impact, plus a blast-radius Service Health view.

Cross-linking from incidents to monitoring signals happens mostly through alert payloads and catalog attributes, not deep telemetry embeds. Better Stack is the exception: monitoring and incidents live in one product.

### Cited Findings
- incident.io: the catalog maps alerts to services, services to teams and teams to on-call schedules. Routing rules match alert metadata against catalog entries, and ownership changes made once flow to every routing rule. — [incident.io blog: escalation policies for microservices](https://incident.io/blog/escalation-policies-microservices); [incident.io catalog page](https://incident.io/catalog); [docs: catalog integration](https://docs.incident.io/on-call/catalog-integration) (vendor-authored)
- incident.io: Datadog monitors can be attached to catalog entries, so alerts create incidents that already know which service and team are involved. Backstage can be synced into the catalog. — [incident.io blog: catalog capabilities](https://incident.io/blog/what-are-the-capabilities-of-incident-ios-service-catalog-and-how-does-it-integrate-with-external-tools)
- incident.io: incidents whose catalog-backed custom field matches an entry appear on that catalog entry. Clicking a catalog-backed field in the incident sidebar opens the entry in a **drawer**, without leaving the incident. — [incident.io changelog: incidents in catalog](https://incident.io/changelog/incidents-in-catalog); also referenced in [incident.io changelog index](https://incident.io/changelog)
- incident.io offers "build your catalog with AI" (changelog) and catalog insights. — [incident.io changelog: build your catalog with AI](https://incident.io/changelog/build-your-catalog-with-ai); [catalog insights](https://incident.io/changelog/understand-your-incidents-better-with-catalog-insights)
- PagerDuty: business services "model how technical services support your business infrastructure". The Visibility Console's Services module shows team, open-incident count, last incident time and current state. — [PagerDuty Visibility Console docs](https://support.pagerduty.com/docs/visibility-console)
- PagerDuty: Service Health Visualization (GA Mar 30, 2026) is a live view of incidents across services that shows blast radius and anomalies over time. Service Custom Fields entered Early Access in May 2025. — [PagerDuty release notes](https://docs.pagerduty.com/get-started/release-notes)
- Statuspage: components are the shared entity between the manage portal and the public page, and incidents attach to components. — [Atlassian blog: connecting incidents and components](https://www.atlassian.com/blog/statuspage/connecting-statuspage-incidents-and-components)
- Rootly: auto-assigns incidents to service owners and auto-tags incidents with ownership metadata from its catalog (vendor blog). — [Rootly: auto-assign to service owners](https://rootly.com/sre/auto-assign-incidents-service-owners-rootly)

### Inferences
- The pattern worth copying is **"catalog entry is a hub, opened in a drawer from anywhere"**: from an incident, a click on the service shows ownership and its other incidents without losing context. Checkstack's system catalog already sits in that role and can also show health checks, SLOs and streams for the system, which the pure incident tools can't do natively.
- Incident-response tools rarely embed telemetry into the incident. They depend on alert payloads. A platform that owns both monitoring and incidents (Better Stack, Checkstack) can differentiate by deep-linking incident to signal to system on both sides.

### Gaps
- No primary source documents exactly how Better Stack incident pages link to the triggering monitor or log query. It is implied by the product being unified, but not verified.
- PagerDuty Service Directory column and navigation details were not retrieved.

## 4. What users complain about and what they praise

### Takeaway
PagerDuty is the reference for "dated, cluttered, hard-to-configure". The complaints centre on schedules and overrides, configuration sprawl and discoverability, though much of the sharpest framing comes from competitors. Better Stack is praised for ease of use and setup. incident.io is praised for Slack-first, opinionated flows, with the trade-off of less customisation.

### Cited Findings
- Competitor-compiled, from 150+ customer interviews (incident.io, Feb 2026). PagerDuty pain points include:
  - "Really outdated UI that engineers hate using."
  - "Doing overrides in PagerDuty is a bit of a nightmare."
  - "Configuration is a mess - too much tech debt."
  - Features gated behind enterprise SKUs.
  - Little help beyond paging.
  Treat these as biased. — [incident.io blog: top 10 PagerDuty pain points](https://incident.io/blog/pagerduty-alternatives-top-pain-points)
- Review sites:
  - The UI is complex for new users. The dashboard "is not very discoverable, making it difficult to learn about many of the advanced features and configuration options".
  - The UI "can feel a little cluttered at times, especially when navigating schedules or incident history".
  - The mobile app is clunky for night-time ack and triage.
  - A counter-view calls the UI/UX "super intuitive".
  — [Capterra: PagerDuty reviews](https://www.capterra.com/p/125693/PagerDuty/reviews/); [G2: PagerDuty reviews](https://www.g2.com/products/PagerDuty/reviews) (snippets surfaced via search summary; not individually verified)
- PagerDuty itself conceded in 2020 that its legacy navigation "hindered user efficiency and feature discoverability". — [Plushcap mirror of PagerDuty blog](https://www.plushcap.com/content/pagerduty/blog/pagerduty-refreshing-pagerdutys-navigation-for-increased-efficiency-and-simplification)
- "Too many places for the same thing": PagerDuty has an Incidents page, an Operations Console (AIOps only), a Visibility Console, a landing page and now a "PD Reliability Console" (Nov 2026), several overlapping incident views split by plan. — [PagerDuty Operations Console docs](https://support.pagerduty.com/main/docs/operations-console); [Visibility Console docs](https://support.pagerduty.com/docs/visibility-console); [release notes](https://docs.pagerduty.com/get-started/release-notes)
- Better Stack on G2: the top pros are "ease of use" (114 mentions) and "easy setup" (93). The top cons are price (22) and missing features (22). One reviewer flagged that editing status pages is limited. The incident-management score is 8.5 vs PagerDuty's 8.6. — [G2: Better Stack vs PagerDuty](https://www.g2.com/compare/better-stack-vs-pagerduty); [G2: Better Stack reviews](https://www.g2.com/products/better-stack/reviews)
- incident.io: Slack-native positioning. The co-founder said the only time to leave Slack is "when you're actually fixing the thing". Comparisons note that opinionated design "may frustrate teams wanting infinite customization", and that it is not built for deep SLO tracking (vendor sources). — [Slack blog interview with Chris Evans](https://slack.com/intl/en-sg/blog/developers/chris-evans-on-the-power-of-automation-in-incident-response); [incident.io blog: Slack-native evaluation](https://incident.io/blog/slack-native-incident-management-evaluation); [incident.io vs FireHydrant](https://incident.io/blog/incident-io-vs-firehydrant-slack-native-incident-management-2025)
- Rootly (competitor) markets against PagerDuty complexity, for example an "epic battle against PagerDuty's overrides UI". — [Rootly: PagerDuty too complex](https://rootly.com/sre/pagerduty-too-complex-meet-a-better-alternative)
- Self-hosted: Uptime Kuma's UI is praised as polished, and a v5 refresh is noted. Gatus is minimal by design. OpenStatus is praised for "beautiful status pages" but is heavier to self-host. — [Bitdoze: Uptime Kuma vs Gatus](https://www.bitdoze.com/uptime-kuma-vs-gatus/); [OpenAlternative: OpenStatus vs Uptime Kuma](https://openalternative.co/compare/openstatus/vs/uptime-kuma)

### Inferences
- The most consistent complaint is about **configuration surfaces** (schedules, overrides, setup sprawl), not the response list. Grouping config under one searchable Settings, as both leaders did in 2026, targets that complaint directly.
- Multiple overlapping incident consoles split by plan or tier is a documented anti-pattern to avoid: "too many places for the same thing". A Checkstack unified Triage inbox should *replace* per-domain issue lists as the primary queue, not become one more list beside them.

### Gaps
- No Reddit r/sre, r/devops or Hacker News threads were found by search, so first-party community sentiment is under-represented. Reviews and competitor blogs dominate.
- No independent (non-vendor) usability study of any of these tools was found.

## 5. Design techniques evidenced to help responders

### Takeaway
The evidenced techniques are vendor-reported rather than measured:
- Ownership-scoped views ("Assigned to me / My teams / All"; "My Incidents" toggle; team pages).
- Personal task home pages.
- Pinned requests and pinned incidents at the top of the queue.
- Bulk triage actions.
- Saved views on home.
- cmd+k and global search, breadcrumbs, recently visited.
- Drawers to peek at related entities.
- Opinionated defaults, with routing driven by the catalog.

No source gave quantitative outcome data on navigation changes.

### Cited Findings
- Ownership scoping: PagerDuty's Assigned to me / My teams / All. — [PagerDuty docs](https://docs.pagerduty.com/incident-management/incidents/navigate-incidents-page). Rootly's "My Incidents" toggle. — [Rootly changelog](https://rootly.com/changelog/2023-11-24-the-new-and-improved-home-dashboard). incident.io team pages and pinned teams. — [incident.io changelog](https://incident.io/changelog/new-and-improved-teams-experience)
- "Requests to me" pinned at top: PagerDuty's responder requests with Accept/Decline at the top of the Incidents page. — [PagerDuty docs](https://docs.pagerduty.com/incident-management/incidents/navigate-incidents-page). Incident pinning (5 max) in the Operations Console. — [release notes](https://docs.pagerduty.com/get-started/release-notes)
- Personal task inbox: incident.io's My Tasks (readiness violations, follow-ups, vacation conflicts). — [incident.io changelog](https://incident.io/changelog/upcoming-navigation-changes)
- Keyboard and search: incident.io's cmd+k menu, Settings search, breadcrumbs and recently visited. — [incident.io changelog](https://incident.io/changelog/upcoming-navigation-changes). PagerDuty global search (2020). — [Plushcap mirror](https://www.plushcap.com/content/pagerduty/blog/pagerduty-refreshing-pagerdutys-navigation-for-increased-efficiency-and-simplification)
- Decluttering: PagerDuty removed count panels, on-call widgets and onboarding banners from the Incidents working list. — [PagerDuty docs](https://docs.pagerduty.com/incident-management/incidents/navigate-incidents-page)
- Context without navigation: incident.io's catalog drawer from the incident sidebar. — [incident.io changelog](https://incident.io/changelog/incidents-in-catalog)
- Severity-first ordering: PagerDuty's legacy high-urgency-first sort. — [PagerDuty docs](https://docs.pagerduty.com/incident-management/incidents/navigate-incidents-page). Rootly's severity-coloured tiles. — [Rootly changelog](https://rootly.com/changelog/2023-11-24-the-new-and-improved-home-dashboard)
- Research methods used for IA: card sorting, A/B tests, interviews and surveys (PagerDuty 2020). — [Plushcap mirror](https://www.plushcap.com/content/pagerduty/blog/pagerduty-refreshing-pagerdutys-navigation-for-increased-efficiency-and-simplification)
- Staged opt-in rollouts with a reversible toggle (incident.io's "Try the new sidebar", FireHydrant's "UI Redesign" beta flag, Statuspage's opt-in simplified interface) are the common way to ship IA changes. — [incident.io](https://incident.io/changelog/upcoming-navigation-changes); [FireHydrant](https://firehydrant.com/changelog/new-incident-navigation-and-functionality-tiers/); [Atlassian Community](https://community.atlassian.com/forums/discussion/1192176/opt-in-to-use-the-new-simplified-statuspage-management-interface)

### Inferences
- For Checkstack, a "Triage" home lines up with the market if it:
  1. defaults to ownership scope (mine / my teams / all) based on catalog ownership;
  2. pins items needing *my* action (assignments, requests) on top;
  3. merges incidents, alerts/anomalies, failing checks and SLO burns into one severity-sorted list with bulk actions;
  4. is a saved view the user can swap (incident.io lets home show incidents *or* alerts).
- A separate personal "My tasks" strip (follow-ups, on-call conflicts, expiring maintenance) suits the home page better than a timeline, judging by incident.io replacing its timeline.
- Ship the new IA behind an opt-in toggle first, as the leaders did.

### Gaps
- No measured outcome data (MTTA, task-completion time) tied to any navigation redesign was found.
- No evidence was found on keyboard-first triage (j/k list navigation, shortcuts) in these tools beyond cmd+k. PagerDuty docs do not mention keyboard shortcuts on the Incidents page.
