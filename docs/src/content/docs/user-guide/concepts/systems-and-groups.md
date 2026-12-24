---
title: Systems and groups
description: Systems are the catalog units you monitor. Groups bundle them by team or domain, and dependencies model upstream/downstream impact.
---

Systems are the backbone of Checkstack (the catalog). Everything else (health checks, incidents, maintenances, notifications) attaches to a System. This page explains what a System is, how Groups organize them, and how Dependencies model real-world impact between Systems.

## Systems

A **System** is the smallest unit you monitor. It usually maps to one logical service in your stack: a database, an API, a worker, a third-party endpoint, a Minecraft server, a Jenkins controller, anything you want to know the health of.

Every system carries:

- A **name** (required) and an optional **description**.
- **Contacts**, which are either platform users or free-form mailboxes (email addresses). Contacts surface on the system page so anyone responding to an incident knows who owns it.
- **Links** (runbooks, Jira boards, dashboards) shown alongside the system.
- Membership in zero or more **Groups**.

> [!TIP]
> Be ruthless about what counts as a System. One System per service is the right granularity. Do **not** clone a service per environment: a "Foo - production" / "Foo - staging" pair is the wrong model. Keep a single `Foo` System and attach [Environments](/checkstack/user-guide/concepts/environments/) to it - one health-check assignment then runs once per environment. If you start making "Foo - login flow" and "Foo - checkout flow", you have probably blurred the line between a System and a health check.

### The system page

Open a system from **Systems** to land on its page at `/systems/<id>`. The page answers two questions in one place:

- **What is going on right now?** When the system is down, degraded or in maintenance, a **status banner** at the top says so in one line ("Down for 34 min, since 13:48 in production"), names what is failing and from how many locations, the incident that is handling it, and how far the problem reaches (dependent systems and status page components). The banner's main button is the next step: **Open INC-208** while an incident is open, **Declare incident** when nobody has declared one yet, **Open maintenance** during a maintenance window. From the banner you can also acknowledge the problem, the same acknowledgement the Triage view uses.
- **What changed recently?** The right rail shows who is on call now and who is next (see [On-call](/checkstack/user-guide/concepts/on-call/)), the owners and contacts, the systems that depend on this one, the systems it depends on, and the newest changes: status changes, incidents, maintenance, health-check configuration changes, automation runs and GitOps syncs.

Below the header, **tabs** split the system's data. Each tab shows a count, with problems in red ("1/4" means one of four checks is failing):

| Tab | What it shows |
|-----|---------------|
| **Overview** | Summary cards: the checks (worst first), the SLOs and the open incidents. |
| **Checks** | Every health check assigned to the system, with its history. |
| **SLOs** | The system's service-level objectives and the downtime they have left. |
| **Incidents** | Every incident reported against the system, plus its maintenance windows. |
| **Anomalies** | Active spikes and drift on the system's metrics. |
| **Logs and metrics** | The log, metric and trace streams linked to the system. |
| **Dependencies** | What the system depends on and what depends on it. Managers edit the edges here. |
| **Dashboards** | Dashboards built for the system. |
| **Automations** | The automations that acted on this system and their latest runs. Open a run to see its steps. Shown only once an automation has run for the system. |
| **Settings** | About, contacts, links, groups, ownership and access, notifications, assistant memory, and the danger zone (delete). |

A tab without data is hidden from read-only viewers. If you can manage the system, tabs you can set up (checks, SLOs, incidents, logs and metrics, dependencies, dashboards) stay visible so you can add the first item: every empty tab says what will be there and offers the button that adds the first item (only if you may create one). The breadcrumb names the system's group when it has one ("Systems > Payments > checkout-api"; with several groups, the first in the Groups order). Old maintenance links open the **Incidents** tab scrolled to its **Maintenance** section. Each tab has its own URL (`/systems/<id>/checks`, `/systems/<id>/incidents`, ...), so you can share a link to it. The **...** menu in the header collects the actions other plugins add, such as **New health check**, **New SLO**, **Declare incident** and **Schedule maintenance**. **Ask the assistant** opens the Assistant panel with the system already in context, together with a one-line summary of its situation (status, open incident, breaching SLOs).

Everything on the page respects your access: a source you may not read is shown as not visible to you rather than as "all clear", and dependent systems you may not see are only counted. The same information is available to the AI assistant through `catalog.getSystemSituation` and `catalog.getSystemActivity`.

### What a System is not

A System is not the same as a host, an environment, or a Kubernetes pod. It is the *logical* thing you care about. The health check is what decides "this URL on this host is the way I observe it". Where a System runs - production, staging, a region - is modeled with [Environments](/checkstack/user-guide/concepts/environments/), which attach to one System many-to-many so a single check fans out across all of them.

## Groups

A **Group** is a flat label that bundles related systems together. Use groups to model:

- **Teams.** "Payments", "Identity", "Platform".
- **Tiers.** "Tier 1", "Customer-facing", "Internal-only".

Use [Environments](/checkstack/user-guide/concepts/environments/) for production, staging and regions: they give you health per environment, custom fields and checks that run once per environment. A group cannot do that.

Groups are flat. Checkstack does not nest groups inside other groups today. A system can belong to multiple groups, so you can cross-cut by team and by tier at the same time.

> [!NOTE]
> Following a group (the **Follow** button on its header on the **Systems** page) automatically covers every system in that group. When a system is added to or removed from the group, people who follow the group hear about it instantly without following each system. To stop hearing about one system in a followed group, **Mute** it from its own Follow button. See [Notifications](/checkstack/user-guide/concepts/notifications/#who-gets-what-following).

Groups are managed on **Systems > Groups** (`/systems/groups`). You can drag systems between groups, edit a group (the row's **Edit** action opens the group editor), and delete them when they become empty. The page carries the same toolbar as the browse view, so you can search and filter the systems and groups lists while you arrange them.

Everyone still **sees** every group (they are shared organizing labels), but **creating, renaming, and deleting** them is team-scoped: you need the global group-manage rule, a group create-capability grant, or - because a system creator may also create groups - a System create-capability grant. New groups are owned by your team, and you can only rename or delete the ones your team owns. Reordering the browse order stays an admin action. See [Teams and access](/checkstack/user-guide/concepts/teams-and-access/).

Each row on the Groups page carries an **owned by \<team\>** badge so you can see at a glance which team may rename or delete it, and a team admin can give another team access with the per-row **Give a team access** action (the same control systems have). Selecting the checkbox on rows you manage reveals a bulk bar to **give a team access**, **add a system to**, or **delete** many groups at once. A bulk delete runs as one step and tells you in one message how many went and why any were kept, for example because they are managed in Git.

> [!TIP]
> Drag-and-drop assignment is keyboard-operable. Focus a system's drag handle, press Space or Enter to pick it up, move between groups with the arrow keys, and press Space or Enter again to drop it (Escape cancels). The assign button on each system row is an equivalent pointer-free alternative.

## Dependencies

A **Dependency** is a directional edge between two systems: "Payment API depends on Payment DB". When the upstream system is unhealthy, the downstream system's effective state reflects that impact.

Each dependency answers "How bad is it when this fails?":

- **Only for information** (`informational`) records the link on the dependency map and never changes the status of the system that depends on it.
- **It works worse** (`degraded`) shows the dependent system as degraded while the other one has a problem.
- **It stops working** (`critical`) shows the dependent system as degraded while the other one is down. Only its own checks or an incident make it **Down**.

```text
            depends on
Payment API  ---------->  Payment DB
   (downstream)            (upstream)
   impactType: critical
```

### Counting only some checks

By default a dependency watches the upstream system's overall health: any failing check, in any environment, drives the impact at the edge's impact type. That is the behavior when you configure nothing.

For finer control, open **Only some checks count** and add rules. Each rule names:

- a **check** (a specific health check of the upstream, or "any check"), and
- an **environment** (a specific environment of the upstream, or "any environment"), and
- how bad it is when that part fails.

As soon as there is a rule, **only what the rules name counts**, and the worst result wins. Examples:

- "Payment API depends on Payment DB **only in `prod`**" - one rule: any check, environment `prod`, it stops working.
- "Payment API only goes degraded when Payment DB's **TLS check in `prod`** fails" - one rule: check `TLS`, environment `prod`, it works worse.
- Use several rules: an outage in `staging` makes it work worse, one in `prod` stops it.

Because each environment is evaluated on its own, such a dependency can catch an environment-specific outage that the upstream's overall status (worst-wins across environments) would otherwise hide.

Turn on **Indirect failures count too** to also warn when something behind the other system fails. This uses the overall status of the systems further away, not their status per environment.

> [!IMPORTANT]
> Dependencies do not auto-open incidents. They affect derived health state and which alerts get suppressed in cascades, nothing more. See [Incidents](/checkstack/user-guide/concepts/incidents/) for the human workflow.

The dependency map lives under **Systems > Dependency map** (`/systems/map`). Node positions are saved per user, so your layout follows you across devices. Each edge line is colored end-to-end by its impact type - muted gray for informational, the degraded status color for degraded, the down status color for critical - as the legend under the map explains, so you can read an edge's impact from any point along the line and not just its arrowhead. Selecting an edge turns the whole line the link blue.

The map opens on what needs attention: failing systems and their neighbors, at a size you can read. Drag to see the rest, or click **Fit** to see more at once. Systems without any dependency are not drawn. They are in the closed list **N systems without dependencies** under the map, with an **Add dependency** link next to each one you can manage and a button that shows them on the map.

Switch between **Map** and **List** at the top. The list names every connected system, worst first, with what it depends on and what uses it. A phone opens the list.

The map arranges every system you have not placed yourself: what a system depends on sits to its right, and columns are ordered so that few lines cross. Systems you have placed never move, new ones go into the free space below. Your layout saves on its own a moment after you move a system. A system gets its place when it has its first dependency. The layout controls:

- **Center on system** - select a system, then rebuild the layout around it, with everything it depends on fanning out to one side and everything that depends on it to the other. Useful when you only care about one central system.
- **Reset layout** - arrange all systems automatically. This replaces your saved positions.

### The dependencies tab on a system

Each system page has a **Dependencies** tab listing what the system depends on (upstream) and what depends on it (downstream). Every neighbor links to its own system page and shows its status and what a failure does, so you can trace impact without opening the full map. The panel and the dependency map are one capability, **View dependencies**: anyone who holds it sees both, and it can be given to guests through the Anonymous role (guests only see edges between systems that are not team-private). Editing edges needs **Edit dependencies** or manage access to the source system through a team grant. If you can manage the system, you add, edit and delete dependencies right there. The right rail repeats the upstream list under **Depends on**.

> [!NOTE]
> The full dependency map is gated by its own access rule and is only available to signed-in users (granted to them by default via their role). It cannot be granted to anonymous visitors: the map exposes the entire system topology, so its access rule is not usable by the anonymous role. Per-system dependency *warnings* (the badges and dashboard signals) stay public, so anonymous visitors still see when a system is affected by an upstream problem - they just do not get the full topology view.

## Putting it together

A small example of how the pieces compose for an e-commerce stack:

```text
Groups:
  - "Payments team": [Payment API, Payment DB, Stripe webhook]
  - "Tier 1":        [Payment API, Checkout API, Storefront]

Systems:
  Storefront    ----(critical)---> Checkout API
  Checkout API  ----(critical)---> Payment API
  Payment API   ----(critical)---> Payment DB
                ----(degraded)---> Stripe webhook
```

A failing Payment DB now drives the derived state for Payment API, Checkout API, and Storefront. A failing Stripe webhook only degrades Payment API. Anyone subscribed to the "Payments team" group sees the relevant notifications; anyone subscribed to "Tier 1" sees the customer-facing ones.

## Browsing systems

**Systems** (`/systems`) lists every system you can read in one table, worst status first, then by name. Each row shows the status, the groups, the owning teams and the signal badges other plugins add (health, incidents, SLOs, maintenance). Click a row's name to open the system page, or the preview button to open a **preview drawer** with the current status, what is failing, the owners and shortcuts into the system's tabs, without leaving the list.

The toolbar searches systems by name and description and switches between two views:

- **Table** (default): the flat list, worst first.
- **Grouped**: collapsible group sections with a health rollup per group. A synthetic **Ungrouped** section collects systems that belong to no group, and a system in several groups appears under each.

Every part of the view lives in the URL, so a filtered view is a shareable link:

```text
/systems?q=checkout&view=grouped
/systems?preview=<system-id>
```

**Groups** (`/systems/groups`) and **Environments** (`/systems/environments`) have pages of their own under Systems in the sidebar.

## Where to edit systems

Systems has no separate management page: management is a mode of the landing page. If you can edit at least one system, through a global rule or a team grant, Checkstack shows you these entry points:

- **Systems page header.** **Configure** switches the page to configure mode, with bulk actions, edit, duplicate and delete per row and the environment chips; **Done** switches back. If you can also create systems, **New system** opens the **New system** page (`/systems/new`): one page with **Basics** (name, description), **Custom fields** (with a preview of the `{{ system.metadata.<key> }}` expression each field is read as) and **Ownership** (the owning team), and one **Create system** button in the save bar. A row's **Duplicate** opens the same page seeded from that system (`/systems/new?cloneFrom=<id>`). After you create a system, the page returns to configure mode, confirms it and offers **Add a health check**, which opens the new system where you attach its first check.
- **System health widget.** On any dashboard, the **System health** widget links to the same configure mode. On an empty install, **New system** takes you straight to the **New system** page.
- **System page.** If you can edit the system, its **Settings** tab is where you edit it: the **About** section holds the name, description and custom fields, saved together with **Save changes** in the bar that appears once you change something; contacts, links, team access and notifications apply at once. A row's **Edit** in configure mode opens this tab. Systems managed in Git show a lock banner instead, because they are edited in Git.

Read-only viewers see none of these buttons. To get edit access to a team's systems, ask a team admin for a grant (see [Teams and access](/checkstack/user-guide/concepts/teams-and-access/)).

```text
/systems?configure=1               # Configure systems
/systems/new                       # New system page
/systems/new?cloneFrom=<systemId>  # New system page, seeded from a system
/systems/<systemId>/settings       # Edit a system (its Settings tab)
```

> [!NOTE]
> Old links keep working: `/catalog/config` and `/systems/config` redirect to configure mode (with `?action=create` they open the **New system** page, as does `/systems?configure=1&action=create`) (`?tab=groups` and `?tab=environments` go to the Groups and Environments pages), and the old per-system history pages `/systems/<id>/maintenance` and `/incident/system/<id>/incidents` open the system's **Incidents** tab.

## UI tour

| Where to go | What you do there |
|-------------|-------------------|
| **Systems** | Browse, search, and preview every system, worst first. Managers switch to **Configure** to create, edit, clone and delete systems. |
| **Systems > Groups** | Create groups, drag systems in and out. |
| **Systems > Environments** | Create environments and their custom fields. |
| **Systems > Dependency map** | Visual graph editor. Click a system to connect it to another. |
| **System page** | See the system's status, what is failing and who owns it; work through its tabs; managers edit everything on the **Settings** and **Dependencies** tabs. |

## Where this maps in the data model

For operators who want to peek behind the curtain:

- Systems live in the `catalog-backend` plugin's schema, in the `systems` table.
- Groups live in the `groups` table; the join is `systems_groups`.
- Hotlinks and contacts live in `system_links` and `system_contacts`.
- Dependencies are stored by `dependency-backend` in the `dependencies` table.

You should rarely need to query these directly, but the structure is open: every read happens through the platform's typed RPC and respects [Teams and access](/checkstack/user-guide/concepts/teams-and-access/).

## Where to go next

- **First system, first check.** Walk through [Set up your first health check](/checkstack/user-guide/guides/first-health-check/).
- **Notifications.** Read [Notifications](/checkstack/user-guide/concepts/notifications/) to understand how group membership drives delivery.
- **YAML-as-code.** The [GitOps](/checkstack/user-guide/concepts/gitops/) flow lets you express systems, groups, and dependencies as YAML in a Git repo.
