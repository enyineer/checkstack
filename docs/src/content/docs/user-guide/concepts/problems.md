---
title: Problems
description: What a problem is, how it opens, recovers, comes back and closes, and what the problem page shows.
---

A problem is one thing going wrong, from the moment it starts until it is over. Features that detect trouble (such as failing checks, anomalies, missed SLOs or disconnected satellites) report it as problems of their own kind. Checkstack keeps one problem for the whole episode instead of a stream of separate alerts, notifies you at its start and at its end, and keeps a permalink page with what was known at the time, even after the live data is gone.

## How a problem lives

A problem moves through four states:

| State | Meaning |
| --- | --- |
| **Open** | It is failing now. |
| **Recovering** | It passed again. It closes once it stayed healthy for its recovery time, unless it fails again first. |
| **On and off** | It recovered, closed and came back soon after. It keeps coming back, so you are told once and not about each return. |
| **Closed** | It is over. |

Three rules decide when you are notified:

1. **Start.** The first failure opens the problem and you get one "opened" message.
2. **Recovery time.** When it passes again it is recovering. It closes after it stayed healthy for the recovery time (each kind sets its own; for a periodic check it is about two runs, between 2 and 30 minutes), and you get one "recovered" message. Failing again inside that time continues the same problem: no new message.
   A problem also closes when nothing checks it anymore: the health check was paused or turned off, or no longer runs for that environment. It then closes at once, and the message says that it is no longer checked, not that it recovered. See [When nothing checks it anymore](#when-nothing-checks-it-anymore).
3. **On and off.** If it fails again within an hour (or four times the recovery time, whichever is longer) after it recovered and closed, the same problem reopens as **On and off** and you get one "flapping" message. You hear nothing more until it stayed healthy for 30 minutes (or three times the recovery time), then one "recovered".

So a check that keeps failing and recovering for hours sends four messages in all: "opened", "recovered", "flapping" and a final "recovered" that sums up how often it came back.

A problem that gets worse sends an "escalated" message. During a maintenance window or an incident with **Hold back alerts**, the problems they cover are silent: a problem that opens during the silence sends nothing for its whole life, and if the silence ends while it is still open you get one "still open" message. A problem announced before the silence still sends its "recovered" message, and one that got worse during the silence sends its "escalated" message when the silence ends, if it is still that bad.

The timeline says that a problem was silenced or linked to an incident. The name of the maintenance window or incident is shown only to people who may see that record.

### When nothing checks it anymore

A problem closes at once when nothing can report its recovery anymore: you pause the health check, switch it off for a system, or take away the environment it ran for. The same happens to a metric anomaly when you turn its detection off.

People who were told about the problem get one closing message. It says that it is no longer checked, because nobody saw a recovery, and the timeline keeps the reason. An [on-call](/checkstack/user-guide/concepts/on-call/) page for the problem ends.

Such a problem never reopens as **On and off**. If the check fails again after you resume it, even a minute later, a new problem opens: you get a new "opened" message and on-call is paged as for any other problem.

Removing the check from the system, or deleting the check, goes further: it deletes the check's problems together with their timeline. An on-call page for them ends, and no closing message is sent.

### First seen

Some problems were already going on when Checkstack first noticed them, for example a check that was already failing when you upgraded to a version that tracks problems. Checkstack cannot know when such a problem really started, so it shows its open time as **First seen** instead of **Opened**: in the problems list, on Home, in the problem's header and timeline, and as a duration of "at least". The AI assistant says "first seen" for these problems too.

## The problems page

**Problems** (`/problems`, its own entry in the sidebar, between Monitors and Incidents) lists every problem you can see. Switch between **Open**, **Closed** and **All**, or search for a word of the title or the name of the system. The environment picker in the top bar narrows the list to that environment; problems not tied to an environment stay in the list and are marked **All environments**.

You only see problems about things you can read. Each kind decides what that means: a problem about a system needs read access to the system, a platform problem needs the matching admin access.

## The problem page

Every notification about a problem links to its page, `/problems/<id>`. It shows:

- **Status**: the current state in one sentence, how long it has lasted, the recovery time and, for a problem that goes on and off, how often it came back.
- **Who handles it**: "You are handling it", "Ada is handling it", or "Nobody is handling it yet". A person or on-call sets it; the timeline records every change. On Home the system's row shows it as "Responder: Ada" under the owner team.
- **What is affected**: the failing parts, with the value now next to the value when it opened. A closed problem shows **What happened** (when it started and ended) and **What was affected**.
- **Timeline**: every step, such as opened, passed again, came back and closed.
- **Linked**: objects linked to it, such as an incident.
- **Earlier occurrences**: earlier problems of the same thing.

With the right access, **More actions** offers **Open incident** (a draft about the affected system, with the problem linked) and **Link to incident** (link it to an open incident). A linked problem's lifecycle shows on the incident timeline as internal updates.

## Responders

A problem can have a **responder**: the one person handling it. Problems itself never picks one; a person or another plugin does, such as on-call, which sets the responder to the person who is on call and later to whoever acknowledges the page. The owning team stays as it is: Home shows both, the team as the owner and the person as "Responder: <name>". On the problem page, people with the **Assign problem responders** capability (Responder level) and read access to the problem can press **Acknowledge** to say that they are handling it, or choose a colleague with **More actions** > **Assign to someone else**. While somebody handles it, **Change** and **Stop handling it** stand next to the name; everyone else sees the name only. When a system has several open problems, Home shows the responder of the most severe one (the longest-open on a tie) and adds "+N others" when other people handle its other problems. A deleted user stops being anyone's responder.

## On the system page

A system's **Problems** tab lists what is failing on it right now (every kind you can read) and follows the environment picker. The tab shows only while something is open; its red badge counts the problems.

## Health check problems

A failing health check opens one problem per check, system and environment, after its failure thresholds are reached. Its page shows the failing run, each collector's error and failed assertions, when it opened next to now. The recovery time is set per assignment (Automatic is twice the check interval, between 2 and 30 minutes). See [health checks](/checkstack/user-guide/concepts/health-checks/#problems-and-recovery-time).

## React to problems with automations

Six automation triggers follow every problem, whatever plugin opened it. In the automation editor's **Add trigger** dialog they are on the **Outcomes** tab, under **Problems**:

| Trigger | Fires when |
| --- | --- |
| **Problem opened** (`automation.problem_opened`) | A new problem opens. |
| **Problem escalated** (`automation.problem_escalated`) | An open problem's severity rises, for example from warning to critical. |
| **Problem keeps coming back** (`automation.problem_flapping`) | A problem comes back soon after it recovered and closed. |
| **Problem recovered** (`automation.problem_recovered`) | The source passes again and the recovery time starts. It can still fail again before it closes; it does not fire for each pass of a problem that goes on and off. |
| **Problem no longer silenced** (`automation.problem_unmuted`) | A maintenance window or incident that silenced an open problem ended and the problem is still open. |
| **Problem resolved** (`automation.problem_resolved`) | The problem stayed healthy for its recovery time and is over, its check was paused, switched off, removed from the system or deleted, or its system was deleted. It was called "Problem closed" (`automation.problem_closed`) before 1.0; saved automations were updated automatically. |

They fire even while the problem's notifications are muted (a maintenance window, a suppressing incident). `trigger.payload` carries the problem: `problemId`, `kindId`, `kindLabel`, `title`, `summary`, `severity`, `state`, `systemId` (empty for platform problems), `environmentId`, `href` (the problem page), `openedAt`, `closedAt`, `flapCount`, `occurrence` and `note`. A run is about the problem's system, so a system target narrows the trigger to the systems you pick. Use a filter for the rest:

```yaml
triggers:
  - event: automation.problem_opened
    filter: "trigger.payload.severity == 'critical' && trigger.payload.kindId == 'healthcheck.check-failing'"
```

Notifications already tell the people who follow a system that its problems opened and recovered, so use these triggers for work a message cannot do. An automation only receives a problem its service account may open. The **AI first look at a critical problem** template (Automations > Templates) asks the AI to read a new critical problem and its system and sends a responder a summary and a first step.

## Retention

Closed problems are kept for 180 days by default. An admin changes this under **Settings > Platform > Problem settings**. Only closed problems are deleted this way. Deleting a system deletes its problems, open ones too, and so does removing a health check from a system or deleting the check.

## Following problems by environment

When you follow a system or a group you can limit the follow to some environments. Open the Follow menu, choose **Only some** under **Environments** and tick the ones you want. **Also problems not tied to an environment** keeps problems that belong to no environment. See [notifications](/checkstack/user-guide/concepts/notifications/#environments).
