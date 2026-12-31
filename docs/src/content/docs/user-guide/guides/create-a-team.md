---
title: "Create your first team"
description: "Group users into a team, grant the team access to specific systems, and verify a non-admin member sees only what they should."
---

A team in Checkstack is a resource-scoped grant. Roles answer "what kinds of things may you do?"; teams answer "which specific resources may you do them to?". This walkthrough creates a team, adds members, grants the team access to a system and its dependent records, and then verifies a non-admin user inside that team sees only those resources.

For the full access model, read [Teams and access](/checkstack/user-guide/concepts/teams-and-access/).

## 1. Open the Teams tab

Open **Settings > Organization > Teams and access** and stay on its **Teams** tab (`/settings/access/teams`). Team managers can reach this tab without platform-admin access: it is shown to anyone holding `auth.teams.read` and to anyone who is a member or manager of at least one team, and lists the teams you can see (every team if you hold `auth.teams.read`, otherwise just the ones you belong to or manage). Creating and deleting teams still requires an admin, but managing an existing team's members and managers does not.

The **Teams** tab lists existing teams with member count and manager flag. Click **New team**.

## 2. Create the team

Fill in the dialog:

- **Name** - a short, recognizable label, for example `Payments Squad`.
- **Description** - optional, but useful when you have many teams.

Save the dialog. The team appears in the list with zero members.

## 3. Add members

1. Find the team in the list and click the **Open team** action (the people icon) in its row. The team's page opens.
2. In the **Members and managers** card, use the search box to find a user by name or email. Only users who have signed in at least once can be found, and current members are hidden from the results.
3. Pick the person, then click **Add member**.
4. Optionally promote a member to **Manager** with the crown button next to them; Checkstack asks first. Managers can edit the team itself (add/remove members, promote managers) without holding a global team-management role.

Repeat for each user you want in the team. The member count updates immediately.

> [!TIP]
> You can add external applications to teams too, in the **Applications** card below. Useful for scoping a CI pipeline's API key to a single set of systems instead of granting it a global role.

## 4. Give the team access

Team membership alone does not grant access. You have to attach the team to specific resources. A team holds one of four roles on a resource: **Viewer**, **Responder**, **Editor** or **Owner**. There are three ways to attach a team:

### From the page of one system, check or dashboard

Most resources expose a **Who can manage this** editor on their page:

1. Open **Systems**, open the system, and switch to its **Settings** tab (`/systems/<id>/settings`).
2. Find the **Access** section. (About, contacts, links, groups, notifications and team access all live on this tab; the **Edit system** action in the header menu opens this tab.)
3. Under **Add a team**, pick the team and the role it gets, then click **Add**. The default role is **Editor**: its members can view and change the resource, even members whose own role does not allow it, and anyone who could already read it still can. Pick **Viewer** or **Responder** for a team that should only see or act on it, or **Owner** to let the team share it with other teams.
4. Use the **Private** toggle to hide the resource from everyone outside its teams.
5. Changing a role, removing a team and the **Private** toggle each ask first and say who gains or loses access. The change applies when you confirm.

Only an Owner of the resource or an administrator can change this editor; everyone else sees the grants read-only. The same editor appears on health-check configurations, incidents and maintenances. Every editable resource that supports team-scoped access exposes it the same way.

### From the team's page (per-team)

Open **Settings > Organization > Teams and access > Teams** and open a team. Its page leads with **Systems this team looks after** (with the team's role on each, and **Add a system**), then **Also covers** (what is attached to those systems), **Members and managers**, **Applications**, and **Beyond its systems**. Use **Give this team access to something else** in the last card to search for something that is not attached to a system, and change a role or remove it there. Every change asks first and says how many members lose access. This is the best place for review, offboarding, or wiring one team across many resources.

### Choose an owning team when you create something

Create forms (systems, health-check configurations, incidents, maintenances, SLO objectives, automations) show an **Owning team** picker. Choosing a team makes that team own the new resource (the team gets manage on it automatically); leaving it on **No owning team** keeps the resource out of team grants: everyone whose role can view that type sees it, and only people whose role can manage that type can edit it. A user who is not a global administrator can create a resource only for a team they belong to that has been granted creation rights for that resource type (see below). The new resource is **managed by the team, and its read access is unchanged** - team grants restrict who can change an object, not who can see it, so whoever could already read that resource type still can (read still requires the normal read permission for the type; it is not made world-readable). Turn on **Private** in the "Who can manage this" editor only if you need to hide it from everyone else.

### Let a team create things

Open the team's page and turn on what its members may create under **What members may create** (for example health checks or automations), then click **Save changes**. This is the authority to create - distinct from membership - so a team used purely for grouping never gains create rights by accident.

For incidents and maintenances there is no separate toggle: **anyone who can manage a system may create incidents and maintenances for that system**. Give a team the **Editor** role on a system and that team can open incidents/maintenances for it, while everyone keeps seeing them.

## 5. Verify the scoping

Sign out and sign back in as a non-admin user who is a member of the team.

What the user should see:

- **Systems** lists only systems they can reach via:
  - A role that grants the global `catalog.system.read` rule (or the wildcard `*`).
  - A team grant on a specific system.
- Health-check configurations are filtered by their own team grant: the configuration list shows only those the user can reach via the global rule or a team grant.
- Incidents and maintenances follow the same model: their lists are filtered, and a user with team `read` on the resource sees it. (A caller with neither the global rule nor any team grant for a resource type gets a clear "not authorized" error rather than a silently empty list.)

What the user should NOT see:

- Systems they have no role-level rule for AND no team grant on.
- The **Organization** and **Platform** settings pages (no `auth.*.manage` or other admin rules from any role they hold). **Settings** itself stays in the sidebar, because everyone has the **Personal** pages.

> [!IMPORTANT]
> A user cannot self-elevate. Their own row on the **Users** page offers no role change and no **Delete**, and the backend enforces the same rule. To add or remove a member's role assignments, an admin must do it from the Users tab.

## 6. Iterate

From here you can:

- Grant the team access to many systems at once: on **Systems**, click **Edit list**, select the rows and use **Give a team access** in the bulk bar (or wire one team across many resources from the team's page under **Settings > Organization > Teams and access > Teams**).
- Demote a manager back to regular member if their workflow changes.
- Delete the team to revoke every grant attached to it. Members retain any roles they hold from other sources.

> [!NOTE]
> Service-to-service plugin calls bypass team grants by design - they authenticate as a built-in service user. End users and external applications go through team checks every time.

## See also

- [Teams and access](/checkstack/user-guide/concepts/teams-and-access/) - mental model and how role rules interact with team grants.
- [Users and teams (developer)](/checkstack/developer-guide/architecture/users-and-teams/) - the internal access-control architecture.
- [Authentication strategies](/checkstack/user-guide/reference/authentication-strategies/) - SSO/LDAP group-to-role mapping that combines with team grants.
