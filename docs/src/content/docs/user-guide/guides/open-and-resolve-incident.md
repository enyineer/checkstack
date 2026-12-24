---
title: "Open and resolve an incident"
description: "Manually open an incident, attach affected systems, post status updates, transition through the lifecycle states, and resolve it."
---

Incidents in Checkstack are hand-reported events: a human decides that something is wrong, opens an incident with the affected systems, and posts updates until it is resolved. Checkstack does NOT auto-open incidents from failing health checks. Failing checks flip the system status, use up the downtime an SLO allows, and notify followers, but the incident timeline is yours to author.

This walkthrough takes you through one full incident: open it, attach systems, suppress notification noise from the affected systems, transition through investigating, identified, fixing, monitoring, and finally resolved.

For the underlying model, see [Incidents](/checkstack/user-guide/concepts/incidents/).

## 1. Open the Incidents page

In the sidebar, open **Incidents** (`/incidents`). The page lists every incident on this instance with title, severity, status, and the systems each one affects.

## 2. Create a new incident

1. Click **Report incident** in the page header. The editor opens as its own page (`/incidents/new`). To start from one system instead, open the system's page and pick **Declare incident** from its header menu (or from the status banner while the system is failing); the system is then preselected. To start from a [problem](/checkstack/user-guide/concepts/problems/), open it (every alert links to it) and click **Open incident**: the title, severity and system are filled in and the problem is linked to the incident.
2. Fill in the editor's sections, top to bottom:
   - **What happened**
     - **Title** - short, descriptive, present tense. For example `Payments API returning 502s`.
     - **Severity** - Informational (stored as `minor`), Major (the default) or Critical. Severity ranks and colors the incident; it does not change how Checkstack alerts.
     - **Description** - optional long-form context: what is broken, who reported it, anything reproducible. Markdown works, and `#` links another incident or maintenance.
   - **Affected systems**
     - **Affected systems** - every system this incident touches. At least one is required. Without the global incident rule, the picker offers only the systems you manage.
     - **System health while open** - leave it **As measured**, or force the systems to **Degraded** or **Down** until the incident is resolved (for issues no health check can detect). A check reporting a worse status still wins.
   - **Notifications** - see step 3.
   - **Ownership** - the team that owns the incident. Required when you can create incidents only through a team.
3. Click **Report incident** in the save bar at the bottom (or press Ctrl+S / Cmd+S). If something is missing, the save bar lists it and jumps to the field instead of saving.

The incident lands with status `investigating` and its page opens.

## 3. Decide whether to send notifications

While the incident is open, new problems on the affected systems keep sending alerts by default.

In the incident editor's **Notifications** section, tick **Suppress notifications** if you do not want followers to hear about new problems on the affected systems while the incident is open. Problems that start during the incident are silent for their whole life and are listed under **Linked problems** on the incident page; one still going when you resolve the incident sends one "still open" message.

> [!NOTE]
> Suppression applies to problems and dependency-cascade notifications for the affected systems. It does NOT suppress the incident's own update timeline - status changes and notes you post are intentionally always sent so on-call channels see your progress. See [Silence alerts](/checkstack/user-guide/guides/silence-alerts/) for the full silencing contract.

To change an open incident, click **Edit** on its page (`/incidents/<id>/edit`), or **Edit** in its row on the Incidents list, then **Save changes**. Saving takes you back to the incident.

> [!NOTE]
> The editor holds only the fields that save together (title, severity, description, affected systems, health override and notification suppression). Status updates, links and team access are living data that you manage on the incident's page (`/incidents/<id>`) - each change there saves immediately.

## 4. Post a status update with the first transition

Once you have started investigating, post your first update:

1. Open the incident (click it in the list).
2. In the **Status updates** section, click **Add update**.
3. Fill in:
   - **Update message** - what you have learned so far, for example "Saw a spike in 502s starting 14:02. Looking at the load balancer logs."
   - **Change status (optional)** - leave on `Keep current` for the first note (still investigating), or transition to a more advanced state as your understanding firms up.
4. Click **Post update**.

The update lands in the timeline with a timestamp.

## 5. Transition through the lifecycle

Checkstack's incident lifecycle is a strict forward path. You move through these states by selecting them in the **Change status** dropdown when posting updates:

| Status | When to use it |
|--------|----------------|
| `investigating` | Initial state. You know something is wrong but not why. |
| `identified` | You have found the root cause. Communication is now about the fix, not the diagnosis. |
| `fixing` | A fix is in progress. |
| `monitoring` | The fix is deployed. You are watching to confirm the impact is gone. |
| `resolved` | Confirmed resolved. The incident closes. |

A representative timeline:

1. **Investigating**: "Saw a spike in 502s starting 14:02. Looking at the load balancer logs."
2. **Identified**: "Root cause is a misconfigured rate limiter on the payments API. Limit was 10 rps instead of 1000 rps."
3. **Fixing**: "Rolling out a hotfix that resets the rate limiter to 1000 rps."
4. **Monitoring**: "Hotfix deployed at 14:31. Error rate dropped to zero. Watching for the next 15 minutes."
5. **Resolved**: "Clean for 20 minutes. Closing this out."

Each status update is its own entry in the timeline; followers receive a notification for each one (on an external channel set to a digest, they arrive bundled in the digest instead).

> [!TIP]
> Who are the followers? Anyone who follows the incident itself, one of its affected systems, a group those systems belong to, or every incident (the **Follow incidents** button on the Incidents list), and has not muted it. Use the **Follow** button in the incident page header to follow just this one incident.

## 6. Attach links

On the incident's page, use the **Hotlinks** section to attach external context: the Jira ticket tracking the postmortem, the runbook you followed, the dashboard you used to confirm recovery. Each link you add saves immediately. Links live on the incident permanently and are surfaced to everyone who can read the incident.

## 7. Resolve the incident

Posting an update with status `resolved` closes the incident:

- It disappears from the default Incidents list; tick **Show resolved** to see it again.
- Notification suppression on its affected systems ends (assuming no other active incident or maintenance is silencing them). Problems it silenced that are still open send one "still open" message.
- The affected systems' pages drop the incident from their status banner, and Home no longer lists it on the systems' cards.

## 8. Manage access to the incident

By default, anyone with the global `incident.incident.read` rule (the **View incidents** capability) can see this incident, except one that is linked only to private systems they cannot read. Declaring, updating and resolving an incident needs the **Respond to incidents** capability (`incident.incident.operate`); scheduling nothing here changes, editing or deleting an incident needs **Manage incidents** (`incident.incident.manage`). Internal updates are visible to holders of **View internal incident updates** (`incident-internal.read`) and to managers. If the incident contains sensitive context (security disclosures, customer-identifying details), restrict it:

1. Open the incident's page.
2. Scroll to the **Who can change this** editor.
3. Use **Add a team that can change this** to pick the team and its role, and turn on **Private** to hide the incident from everyone outside its teams.
4. With **Private** on, the incident is invisible to users who lack both a global role and a team grant.

> [!TIP]
> The same "Who can change this" editor is on every resource's page. See [Create your first team](/checkstack/user-guide/guides/create-a-team/) for the team management workflow.

## See also

- [Incidents](/checkstack/user-guide/concepts/incidents/) - lifecycle, status semantics, and how incidents relate to health-check failures.
- [Silence alerts](/checkstack/user-guide/guides/silence-alerts/) - operator-facing rules for suppressing notifications.
- [Schedule a maintenance window](/checkstack/user-guide/guides/schedule-maintenance/) - the planned-disruption counterpart.
