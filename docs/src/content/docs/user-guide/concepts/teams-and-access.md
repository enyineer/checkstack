---
title: Teams and access
description: Users, roles, and teams compose Checkstack's access model. Roles answer "what may you do?", teams answer "to which resources?".
---

Checkstack's access model is built from three pieces: identity, roles, and teams. Identity says who is making a request. Roles bundle coarse permissions ("can manage users", "can read systems"). Teams scope those permissions to specific resources ("you may manage the Payment API system, but not the Identity API"). This page is the operator-level synthesis. For the wire-level contract see the developer-facing [Users and teams](/checkstack/developer-guide/architecture/users-and-teams/) doc.

## Who is making the request

Every request to Checkstack carries an identity, which is one of three types:

- **Real user.** A human who logged in through one of the configured authentication strategies (credential, SAML, LDAP, GitHub OAuth, ...). Carries roles and team memberships.
- **Application.** An API key for an external machine client. Also carries roles and team memberships. Configured under the Applications tab.
- **Service.** Plugin-to-plugin internal calls. Trusted implicitly and bypasses role and team checks. You will not see service identity in any UI; it is purely internal.

For everyday access decisions, "real user" and "application" behave identically. The split exists so admin surfaces can treat them separately (humans have a lifecycle, API keys are replaced from time to time).

> [!NOTE]
> See [API keys](/checkstack/user-guide/reference/api-keys/) for the application identity flow and how to issue, replace, and revoke keys.

## Roles

A role is a named bundle of **capabilities**. A capability is a readable unit of access such as "View incidents", "Manage incidents" or "Edit health checks". Each capability sits on a level (view, operate, edit or admin), may require other capabilities (managing incidents needs viewing them, so granting one pulls in the other), and stands for the technical access rules a plugin registers, like `incident.incident.manage`. A user who holds several roles gets the union of their capabilities. Deeper background is in [Capabilities](/checkstack/developer-guide/backend/capabilities/).

### Built-in roles

Four presets and the Anonymous role are built in. The presets are computed from the capabilities that exist on your instance, so a new plugin's view capability shows up in Viewer without anyone editing a role. Presets are read-only: to change one, create a custom role that starts from it.

| Role | What it covers |
|------|----------------|
| Admin (`admin`) | Everything: users, roles and teams, secrets, publishing status pages, integrations, GitOps, notifications and platform settings. Holds the wildcard `*` rule. |
| Editor (`editor`) | Everything Responder can do, plus creating and changing configuration: systems, health checks, SLOs, dashboards, automations, streams and status pages. Cannot publish status pages, manage users, roles or secrets, or change platform settings. |
| Responder (`responder`) | Everything Viewer can do, plus acting on existing things: acknowledge problems, respond to incidents and maintenances, pause and resume health checks, run automations, mute anomalies and log patterns. |
| Viewer (`viewer`) | Can see systems and what runs on them: health, incidents, maintenance, SLOs, dashboards, status pages, logs, metrics and traces. Cannot change anything, and cannot see users, roles, teams or platform settings. This is the default for new users, users created by an admin and first-time external logins (SAML, LDAP, GitHub). |
| Anonymous (`anonymous`) | Logged-out visitors. See [Visitors who are not signed in](#visitors-who-are-not-signed-in). |

> [!NOTE]
> Older versions had a role named `users`. It was replaced by Viewer when you upgraded to 1.0. If you had customized it, it is kept as a custom role named "Users" with exactly the access it had. See [Upgrading to 1.0](/checkstack/user-guide/installation/upgrading-to-1-0/).

### Your own roles

Create more roles under **Settings > Organization > Teams and access > Roles** (`/settings/access/roles`). The Roles page lists the built-in roles (they cannot be changed; **Duplicate** makes a copy you can edit), your own roles, and a link to what visitors who are not signed in can see.

The role editor is a full page: **New role** opens `/settings/access/role/new`, **Duplicate** opens the same page with a copy (`/settings/access/role/new?from=<role id>`), and **Edit** opens `/settings/access/role/<role id>`. Built-in presets are never edited there: opening one offers to duplicate it, and the Anonymous role points you to **Visitors**. The page has four sections, in the order you decide them (the index beside them jumps between sections on a wide screen):

1. **Basics**: the role's name and description.
2. **Starting point**: **From scratch**, Viewer, Responder or Editor. Roles you cannot give out yourself are disabled.
3. **What this role allows**: tick permissions, grouped by feature. Closed groups say how many are ticked ("2 of 3"), a group with something ticked is open, and **Search permissions** and **Selected only** narrow the list. The levels (See, Edit, Manage, Administer) are explained once above the list. A permission another ticked one needs is ticked and locked, with the reason.
4. **Detailed permissions**: rarely needed technical permissions that none of the entries above covers. The section starts collapsed unless the role already has some.

The save bar sums up the selection (for example "6 selected, 1 with administrator rights") and lists anything that blocks it, such as a missing name, with a link that jumps to the field. Choose **Review and create** (or **Review changes** on an existing role, also Ctrl or Cmd + S) to see a diff before anything is saved: the capabilities the role gains and loses, how many users and applications are affected, warnings, and every validation problem with its fix. You can only save a role the preview accepts; after saving you return to the roles list. Leaving the page with unsaved changes asks first. The assistant can draft the same role for you: ask it to design a role and confirm the proposal on the card.

You can only give out access you hold yourself. A permission you do not have is disabled with the reason. A role manager who cannot manage incidents cannot create a role that can. Custom roles are deletable and assignable. The built-in Anonymous role is filtered out of the role-assignment UI so admins do not hand it to a person. You cannot change the access of a role you hold yourself. The last administrator cannot be deleted or lose the role: the server refuses it, also when two people try at the same moment.

> [!TIP]
> Pick role granularity at the team-coordinator level. "On-call responder" or "Status page editor" works well. Avoid one role per individual capability; that path leads to dozens of nearly-identical roles.

### Visitors who are not signed in

A new instance opens three things to visitors, because somebody publishes or shares each of them on purpose: published status pages, public dashboards and wall screens. This is the choice **Published pages only**. Visitors see no systems, health, incidents, maintenances, SLOs or anomalies until you choose more. They can only get permissions that are safe for them, and private systems stay hidden from them whatever you choose.

Manage it under **Settings > Organization > Teams and access > Visitors** (`/settings/access/guests`). Pick one of the cards, or **Choose yourself** to tick single permissions, then click **Save changes**. A review shows what visitors gain and lose before anything takes effect.

| Choice | What visitors see |
|--------|-------------------|
| Nothing | The sign-in page. Published status pages, public dashboards and wall screens close for them too. |
| Published pages only | Published status pages, public dashboards and wall screens they have a link to. Nothing else. This is the default. |
| Systems and their health | The above plus all systems, how they are doing and what is wrong with them: systems, health status, dependencies, anomalies and current issues. |
| Status overview | The full status picture: the above plus incidents, maintenances and SLOs. |

> [!WARNING]
> **Nothing** also closes status pages that you published, on your own domain too. They stay published, but only people who are signed in can open them. Visitors are asked to sign in instead.

**What this means** lists everything a visitor can open with your choice, by area, whether it is open by default or because you chose it. **Choose yourself** offers only permissions visitors may have. **View public dashboards** normally comes with **View systems**; the list below the permissions lets you open public dashboards without it, as the default does.

Your choice is complete and stays as it is. Once you have saved one, no restart, no new version and no plugin you install later opens anything else to visitors. As long as you have never chosen, a newly installed plugin may open what it publishes on purpose, and the Visitors page lists it at once. To **see it as a visitor**, open the home address in a private window (or sign out): you see exactly what a visitor sees. The page shows the address with a copy button.

A guest whose Anonymous role holds **View problems** sees Home's "Needs attention" list with current issues of public systems (no detail text, owners or acknowledgements), and one that holds **View dependencies** sees the dependency map; a guest without them keeps the sign-in card on Home. The sidebar hides every page the visitor's role cannot open, and live updates reach a guest only for data the Anonymous role may read.

## Teams own systems

Roles answer "what kinds of things may you do?" Teams answer "to which resources?". The simplest way to run Checkstack with several teams is: **a team owns systems, and everything attached to a system follows the team's role on it.** You give the Payments team a role on the Checkout system once. Its incidents, maintenances, health checks and SLOs then follow that role, with nothing to grant per incident or per check.

A team carries:

- A list of **members**: people, and API applications that then have the same roles.
- A list of **team managers**, who can manage that team's membership and managers without holding global admin.
- A list of **roles on resources**: "this team is a `<role>` of `<resource>`".

### The four team roles

A team has one of four roles on a resource. Each role includes the ones before it.

| Role | The team can | Typical use |
|------|--------------|-------------|
| Viewer | See the resource and what is attached to it. | Stakeholders, support. |
| Responder | Also act on it: acknowledge, post updates, resolve an incident, run a check now. | On-call. |
| Editor | Also change and delete it, and change its configuration. | The team that runs the system. |
| Owner | Also share it: give other teams a role on it. There is one owning team per resource. | The accountable team. |

Making a team the owner of a resource moves the previous owner down to Editor.

### Attached things follow the system

Some things hang off a system: incidents and maintenances (operational records), and health-check assignments, SLOs, log, metric and trace streams, automations and dashboards (configuration). A team's role on the system applies to them:

| What you do | Incidents and maintenances | Health checks, SLOs, dependencies, dashboards, streams, status pages |
|-------------|----------------------------|--------------------------------------------|
| See it | Role on **any** linked system | Role on **any** linked system |
| Act on it (operate) | Responder or higher on **any** linked system | Responder or higher on **every** linked system |
| Change or delete it (manage) | Editor or higher on **any** linked system | Editor or higher on **every** linked system |

The rule behind the table: records people work during an incident are shared by every system they touch, so one system's team can handle them. Configuration is only changed by someone who may change everything it covers, so an SLO across two systems needs the role on both.

A thing with no linked system gets only the roles granted directly on it. You can still grant a team a role on one incident or one check; that works alongside what it inherits.

> [!NOTE]
> Inheritance is rolling out type by type. Incidents, maintenances, health checks and SLOs follow their systems today. Dependencies, system dashboards, log, metric and trace streams and status pages follow their systems too. Automations are not linked to a system, so they keep their per-automation grants. Anomalies and triage issues have no grants of their own: a team Responder on a system acknowledges and suppresses its anomalies and issues, a Viewer only sees them.

### Who has access to one thing

A user has access to a resource when at least one of these is true:

1. They hold a role with the relevant **global** access (for example the View incidents capability, which stands for `incident.incident.read`, or the wildcard `*`).
2. They are a member of a team with a role on the resource, or on a system it is attached to, that covers what they want to do.

In other words: roles cut access "wide" (everyone can read everything), teams cut it "narrow" (only the Payments team can manage the Checkout system).

### Private systems

> [!IMPORTANT]
> A system marked **Private** opts out of the global path entirely. Only teams with a role on it reach it, even a user with the global `catalog.system.read` rule cannot see it. **Private carries over to everything attached to it.** An incident, maintenance, SLO or health check whose systems are all private is private too, and is hidden from everyone without a team role, whatever their global rules. Logged-out visitors never see a private resource. Use this for sensitive systems.

An incident that also touches a system that is not private stays visible to people who can read that system.

> [!NOTE]
> Private is enforced on the resource you set it on, plus what is attached to it. A system's sub-records (contacts and links) follow the **system's** access, so making the system private also hides them.

**Privacy stays when the system goes.** When you delete a private system, what stays behind and was private only through it (an incident, a maintenance, a health check) becomes private itself, and the teams of the system keep the role they had on it. Nothing becomes visible because its system is gone. The same holds when you take something off its last system, for example when you unassign a health check, unlink a stream or remove every system from a status page. To make it visible again, switch off **Private** in its **Access** section.

One case is not covered: a status page that shows a group follows the systems in the group. When the last private system leaves the group, the page is no longer private through it. If the page must stay hidden, switch on **Private** in the page's own **Access** section.

**A private resource always keeps a team.** Nobody without a team role can open a private resource, administrators included. Checkstack therefore refuses to delete a team, or to remove it from a resource, while it is the only team that can open something private. The message names what would be lost: give another team access to it, or make it visible to everyone, and try again.

## Admin vs member

Two practical distinctions you will hit:

- **Platform admins** (users with the `admin` role) can do anything. They manage users, roles, teams, and resource access settings across the whole platform.
- **Team managers** (users in a team's `team_manager` list) can manage that specific team's **membership and managers**. They cannot touch other teams, grant the team access to resources, or do platform-wide admin work.

This is the usual delegation pattern: a small number of platform admins, and per-team managers who run their own corner.

## Who can do what (permissions)

Every team-related action maps to an access rule (granted via a role) and, for some actions, to being a manager of the specific team. "Admin" below means holding `auth.teams.manage` (the `admin` role has it).

| Action | What you need |
|--------|---------------|
| View ALL teams (and "who can change this" on any resource) | `auth.teams.read` |
| View your OWN team(s) and their members | be a member or manager of the team (no global rule needed) |
| Create a team | `auth.teams.manage` (admin) |
| Delete a team | `auth.teams.manage` (admin). Refused while the team is the only one that can open a private resource |
| Rename / edit a team's details | be a manager of that team (or `auth.teams.manage`) |
| Add / remove team members | be a manager of that team (or `auth.teams.manage`) |
| Promote / demote team managers | be a manager of that team (or `auth.teams.manage`) |
| Grant or revoke a team's access to a resource (the **Who can manage this** editor, **Give a team access**) | **share** on that resource: `auth.teams.manage` (admin), the resource's own `<plugin>.<resource>.manage` rule, or membership of a team that is **Owner** of that resource. A team that is only Viewer, Responder or Editor of it, or has no role, cannot share it or elevate itself. The first grant on an otherwise-unscoped resource still needs one of the global rules. |
| Make a resource **team-only** (private) | Same **share-on-the-resource** rule as granting access |
| Allow a team to **create** a resource type (create-capability) | `auth.teams.manage` |
| Create a resource **owned by a team** | one of: the global `<plugin>.<resource>.manage` rule; membership of a team that has a create-capability grant for that type; a create-capability grant on a **sibling** type (e.g. a team that may create Systems may also create catalog Groups and Environments); or (incidents) a Responder-or-higher role on the target system, with no owning team needed |

Key takeaways:

- **Team managers** are about running a team (members + managers). Handing out a team's access to a *specific* resource is delegated to whoever can **manage that resource**: a global `auth.teams.manage` admin, a holder of the resource's own manage rule, or an Owner team of it. So the owning team of a system can add or remove other teams on that system and choose their role, without platform-admin. A Viewer, Responder or Editor team cannot, and cannot elevate itself. Granting a team the standing right to **create** a resource type is still an admin (`auth.teams.manage`) action.
- **Reading** is scoped, not all-or-nothing: `auth.teams.read` lets you see *every* team and what manages any resource, but even without it a team member or manager always sees *their own* team(s) and can open the Teams page to run them. Read of the resources themselves stays global unless the resource is marked team-only. Catalog **Groups** and **Environments** follow this: everyone still sees them (they are shared organizing labels), but creating, renaming, and deleting them is team-scoped.
- **Creating** a team-owned resource has four independent paths (global manage, a per-type create grant, a sibling-type create grant, or a role on the parent system that covers the action) - a user needs only one of them. The sibling path is what lets a team that can create Systems also create the Groups and Environments those systems belong to, without a separate grant.

## What a private system hides

A private system is visible only to teams with a role on it. The privacy carries over to what is attached to it:

- **Incidents and maintenances** attached only to private systems are hidden from a caller without a team role on one of them. One that also affects a system the caller can read stays visible.
- **An incident or maintenance marked private** itself stays hidden everywhere it could surface: the system page and system hub, the per-system lists, published status pages, their detail pages and the mails to their subscribers, and the upcoming maintenance on Home. Only its team, a team with a role on one of its systems, and the platform itself see it.
- **Dependencies** of a system are read with the system's own access, and a warning, on the system page or on Home, never names an upstream system the caller cannot read. A notification reaches everyone who follows the affected system, so it never names a private upstream system.
- **Anomaly settings** list per-system exceptions and open anomaly counts only for systems the caller can read.
- **Stream pickers** (log, metric and trace streams in the health check editor) list only streams the caller can read.
- **Anomalies** are listed only for systems the caller can read, and ignoring one needs the **Ignore anomalies** capability (`anomaly.anomaly_feed.operate`) plus read access to the system.
- **The system hub** shows a source (incidents, SLOs, health checks, anomalies and so on) only to a caller who holds that feature's read rule, or has a team role on the system, in addition to being able to read the system. A source the caller may not read is reported as not checked, never as "all clear".
- **Triage and Home** list only problems on systems the caller can read, and the "healthy" count never includes a system with a problem in a source the caller cannot see. When the count cannot be stated honestly it is not shown.

## How access is checked

When a plugin needs to know whether the current user can see or change a particular resource, it does not reimplement team logic. The auth backend exposes service-to-service endpoints that every other plugin uses:

- A single-resource check for fast-path decisions ("can this user resolve incident X?").
- A list filter for list paths ("of these incident IDs, which ones can this user see?").

Both take a `hasGlobalAccess` argument (the caller's role-based verdict). On a private resource the global verdict is ignored. Otherwise the backend returns true when global access is granted, or when a team role covers the action. For a thing attached to systems, "a team role" includes the team's role on those systems, resolved in a fixed number of set-based queries however many items are listed.

Every plugin that respects team access uses the same engine. If you make a team Editor of a system, the catalog, the incident list, the dependency map and any third-party plugin that integrates correctly all honor it.

## Why can or can't someone do this?

Open **Settings > Organization > Teams and access > Access checker** (`/settings/access/checker`), ask the assistant, or call `auth.explainAccess`. Pick who (a user, application, team, role or guest) and what they want to do (a capability, or an action on an object). The answer says allowed or denied, which role or team role grants it (and through which system), what blocks it (a private marker, a missing permission, a missing role on every system), and the cheapest fix, worded for who you asked about: for guests it says to turn the permission on under **Visitors** (or that only people who are signed in may have it), for a role to add it to the role, for a person to give a role that includes it. Technical rule ids appear only under **Advanced**. The checker offers only the kinds of principal you may ask about, and links can prefill the question.

You can always explain your own access: where a page says you are missing access, a **Why can't I?** link opens the same answer for you. Explaining someone else needs permission to read roles and users or teams. On the Users page, **View access** opens a summary of one user's roles, teams with their roles on systems, and effective capabilities by feature, with a **Why?** box for a specific permission.

## Common configurations

A few patterns that show up often:

- **Open read, locked write.** Default: new users get Viewer, which can see systems and what runs on them but change nothing; managing anything requires a higher role.
- **Per-team ownership.** Default users have global read. A team is Editor of the systems it runs (Payments team owns Payment API, etc.) and its incidents, checks and SLOs follow.
- **On-call without admin.** Give the on-call team the Responder role on the systems it covers. They acknowledge and resolve incidents there, and cannot reconfigure anything.
- **Tight read scoping.** Some systems are marked private. Default users do not see them or anything attached to them; only their team does. Useful for compliance-sensitive systems.

## UI tour

| Where to go | What you do there |
|-------------|-------------------|
| **Settings > Organization > Teams and access > Users** (`/settings/access/users`) | Add users (credential auth, Viewer preselected), assign roles, deactivate, and open a person's access summary. (Admin.) |
| **Settings > Organization > Teams and access > Roles** (`/settings/access/roles`) | Duplicate built-in roles, create and edit your own on the full-page role editor (`/settings/access/role/new`, `/settings/access/role/<role id>`) with a review before it applies. (Admin.) |
| **Settings > Organization > Teams and access > Visitors** (`/settings/access/guests`) | Choose what visitors who are not signed in can see, with a review before it applies. (Admin.) |
| **Settings > Organization > Teams and access > Access checker** (`/settings/access/checker`) | Ask why a user, application, team, role or guest can or cannot do something. |
| **Settings > Organization > Teams and access > Teams** (`/settings/access/teams`) | The first tab of Teams and access, shown to people who can change teams: `auth.teams.manage` holders and managers of at least one team. A plain team member does not see the page; **Settings > Personal > Profile** lists their teams and their role in each instead. The tab lists the teams you can see - every team with `auth.teams.read`, otherwise just the ones you manage - with the number of members and of systems each one looks after (sortable). Create teams (admin) and open one to see its page (see [The team page](#the-team-page)). |
| **Settings > Organization > Teams and access > Applications** (`/settings/access/applications`) | Issue API keys and assign them roles. (Admin.) Teams are assigned on the team page. |
| **A system's page > Settings tab > Access** | See which teams look after the system and their roles, add or remove teams, change a role and mark the system private. Owners of the system and admins can edit; everyone else sees the grants and who to ask. |
| **A resource's page -> Who can manage this** | See who can change a resource (and the people by name), and (with the Owner role or admin) grant a team access to it. The same editor appears on health-check configurations, incidents and maintenances. |

## The team page

Open a team from the list (the address becomes `/settings/access/teams?team=<id>`). The page leads with what the team looks after, in this order:

1. **Systems this team looks after.** Each system with the team's role on it (Viewer, Responder, Editor or Owner). If you may share a system (you are an admin, may manage all systems through your role or your own team is its Owner) you can change the role, remove the system, or add another system with a role. Systems you cannot share show the role as a badge. Lowering or removing your own team's last Owner or Editor role asks for confirmation first, because you could not undo it yourself.
2. **Also covers.** Counts of what the team reaches through those systems: incidents, health checks, SLOs, streams, dashboards, status pages and dependencies. Nothing to configure here; it shows what the roles above already imply.
3. **Members and managers**, then **Applications.** The people on the team, its managers, and the API applications that can do what the team can.
4. **Channels and Following.** Shown to the team's managers and notification admins: the team's shared notification channels and what the team follows. See [Send a team's alerts to a shared channel](/checkstack/user-guide/guides/team-channels/).
5. **Direct access and creation rights.** Roles granted straight on one incident, one check or any other non-system object, plus which resource types the team may create. A grant on something that has since been deleted reads "Deleted incident" (or the matching type) with a remove button for administrators, never a raw id. Checkstack also removes such leftovers by itself: deleting an object releases its grants, and a safe background sweep at startup and every six hours clears the rest.

```text
/settings/access/teams?team=3f2a9c1e-0000-4000-8000-000000000000
```

## A system's Access section

Open a system, then its **Settings** tab and the **Access** section. It lists the teams that look after the system with their roles (the system header says "Looked after by Payments (Editor)", and "Owned by" only for a team that holds the Owner role), marks whether the system is **Private**, and explains that attached things (incidents, checks, SLOs, streams, dashboards, status pages) follow these teams using the any and every rules above. Owners and admins can add or remove teams, change roles and toggle Private. If you can view the system but not edit it, the section says so and names who to ask, for example: "You can view this system but not edit it (needs the Editor role): ask an Owner of team Payments."

## Managed by, on attached things

An incident, maintenance, health check, SLO, stream, dashboard or status page shows who looks after it, including access it inherits: **via System Checkout (Payments, Responder)**. When you cannot edit something, the page tells you why and who to ask, and a **Why can't I?** link opens the access explanation for that exact action.

## Two ways to manage grants

There are two complementary places to wire teams to resources, and they share one engine:

- **From the resource** ("Who can manage this" editor on a system / health-check / incident / maintenance): scope *this* resource to one or more teams. Best when you are already looking at the resource.
- **From the team** (team page): review everything a team can touch **by name**, change a role, revoke it, or add a system by searching for it. Best for review, offboarding, or setting a team up across many resources at once.

Create forms also expose an optional **Owning team** picker to give a team a role on a new resource at creation time. For incidents and maintenances you can leave it empty: the team's role on the system already applies.

## Deferred for later

A few things are intentionally out of scope for the current release and tracked separately:

- **Audit log.** Checkstack does not yet ship a built-in audit log of role/team/grant changes.
- **CSV exports.** Bulk export of users and teams is not built in; the data is queryable via the API.
- **SLO objective labels.** SLO objectives have no human-readable name, so in the Teams grant list they show the owning system id rather than a friendly label.

## Where to go next

- **Hands-on.** Walk through [Create your first team](/checkstack/user-guide/guides/create-a-team/).
- **API keys.** [API keys](/checkstack/user-guide/reference/api-keys/) covers application identities.
- **Authentication strategies.** [Authentication strategies](/checkstack/user-guide/reference/authentication-strategies/) covers SSO, SAML, LDAP, and friends.
- **SAML/LDAP setup.** [Configure SAML SSO](/checkstack/user-guide/guides/configure-saml-sso/) and [Configure LDAP](/checkstack/user-guide/guides/configure-ldap/).
