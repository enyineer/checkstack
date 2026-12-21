---
title: On-call
description: Schedules, rotations, overrides, escalation policies and pages, so you know who answers for a system right now, who is paged and who is next.
---

On-call answers one question: who do I reach about this system right now? A schedule says who is on call and when, an escalation policy says who is reached next when nobody answers, and an attachment ties both to a system, a system group or a team. The answer shows on the system's page, on the groups table, on a team's page and in your own My tasks on Home.

On-call lives under **Incidents > On-call** in the sidebar (`/oncall`). Escalation policies are next to it under **Incidents > Escalation policies**.

## Schedules

A schedule has a name, a time zone and one or more **layers**. Layers stack: the first layer has the highest priority and wins wherever it has coverage, the layers below fill the gaps.

A layer holds:

- **People in rotation order.** The first person is on call first, then the next, and so on around the list.
- **How often it rotates.** Every N hours, days or weeks, handing over at a time of day you choose (for example Mondays at 09:00). Handoffs follow the clock of the schedule's time zone, so they stay at 09:00 across a daylight saving change.
- **Everyone on call together.** Turn this on and nobody rotates: all the people are on call at the same time.
- **Windows.** Limit a layer to weekly windows such as weekdays 09:00 to 17:00, or nights 22:00 to 06:00. Outside its windows the layer has no coverage and the layers below show through.

A common setup is two layers: a business-hours layer with the people who work days, and an always-on layer below it for nights and weekends.

### Overrides

An override puts one person on call for a period instead of the rotation: a swap, a day off, someone covering a gap. Overrides win over every layer. When two overrides overlap, the newer one wins. In the editor choose **Add override**, pick who covers and either a preset ("Starting now, for 8 hours") or an exact start and end. Overrides apply right away; they are not part of the unsaved changes of the editor.

### The 14-day timeline

The schedule editor shows the next 14 days: one row per layer and a final row with the result. It updates as you edit, before you save, so you can check a rotation before it matters.

### Mirroring a schedule from another tool

A schedule can also **mirror** a rotation that lives in another tool, such as GoAlert, instead of defining layers here. Checkstack reads who is on call from that tool and matches each person to a Checkstack user by verified email (or a mapping an administrator sets by hand). See [Connect GoAlert schedules to on-call](/checkstack/user-guide/guides/connect-goalert/). To open a matching incident in another tool for every page, see [Mirror on-call pages to an incident system](/checkstack/user-guide/guides/mirror-pages-to-an-incident-system/).

## Attaching on-call

A schedule only answers for what it is attached to. Open the schedule and use **Attached to** to attach it to:

| Target | Who may attach it |
| --- | --- |
| A system | Someone who may manage that system |
| A system group | Someone who may manage that group |
| A team | Someone who may manage the schedule |

One schedule answers for a target. Where several attachments could apply, the most specific wins:

1. The **system's own** attachment.
2. Otherwise the attachment of one of its **groups**. If several groups carry one, the group with the lowest id wins, so the answer never flips between reads.
3. Otherwise the attachment of the **team that owns the system** (or, without an owning team, an editor team).

A system page therefore says "Inherited from the group Payments" when its answer comes from a group.

## Escalation policies

A policy is an ordered list of **levels**. Each level names who it reaches (a schedule, a person or a team) and how long to wait for an acknowledgement before the next level. The whole chain can repeat a number of times when nobody answers.

When you attach a schedule you may also attach a policy. Without a policy the chain is one level: the schedule itself.

| Target in a level | Reaches |
| --- | --- |
| Schedule | Whoever is on call on it right now |
| Person | That person |
| Team | Every member of the team |

## Where you see it

- **System page:** the right rail shows who is on call now and who is next, and where the answer is inherited from.
- **Groups table** (Systems > Groups): an **On call** column.
- **Team page** (Settings > Teams and access): an **On call** card.
- **Home > My tasks:** a task for every system you are on call for right now.

If a read fails, the card says it could not be loaded; it never shows an empty "nobody" for a failure. If you may not read on-call data at all, the cards are hidden.

## Who may do what

On-call has two resource types, **schedules** and **escalation policies**, each with read and manage levels. Both are team-scopable: a team that owns a schedule manages it without a global role. The **View on-call** capability lets someone see who is on call and the schedules; **Manage on-call** lets them build schedules and policies. See [Teams and access](/checkstack/user-guide/concepts/teams-and-access/).

## Moving from "On-Call" contact labels

Earlier versions treated a system contact labelled "On-Call" as the person on call. When you upgrade, every system with such user contacts gets a schedule named "<system> on-call" with one always-on layer holding those people (all on call together), a one-level policy, and an attachment to the system. Nothing is lost: the contacts and their labels stay as they were. The migrated schedules have no owning team yet; add one in the schedule's access settings.

Contacts no longer decide who is on call. Edit the schedule instead.

## Paging and escalation

A **page** is an alert sent to the people on call that must be acknowledged. It is more than a notification:

- It is **critical** and bypasses quiet hours and digests, even when you turned the critical bypass off. It goes to every channel you use, including phone calls.
- It carries an **Acknowledge** button (Slack, Discord, Telegram) and, in a phone call, a key press.
- It **escalates**: when nobody acknowledges within the level's time, the next level of the policy is paged. After the last level the chain starts again as many times as the policy says, then the page **expires** and the team that owns the system is told.
- It can **escalate early from a phone call**. A call flow can offer an Escalate key: pressing it sends the page to the next level at once, and **Decline** only records that you declined. See [What the outcome cards do](/checkstack/user-guide/concepts/call-flows/#what-the-outcome-cards-do).

### When a page opens

- **A problem opens** on a system whose effective attachment has an escalation policy (the system's, else its group's, else its team's). A problem that is muted or silenced by maintenance pages nobody. With a schedule but no policy nobody is paged, but the person on call becomes the problem's responder.
- **Someone presses Page on-call** on a system page, a problem or an incident. This needs the **Respond to pages** capability (or the Responder role of a team on the system) and works with a schedule alone.
- **An automation** runs the action *Page on-call for system*.

There is one open page per system and problem: a second problem on the same system opens its own page, the same problem never pages twice.

### Answering

Acknowledge from the page itself (**Incidents > On-call pages**), from the chat button or phone key, or with **Acknowledge** on Home. All of them are the same acknowledgement: escalation stops, you become the problem's **responder**, and the system shows as acknowledged on Home. If the problem recovers, its pages resolve by themselves.

Being paged is enough to acknowledge **that page**: the Acknowledge button on the page, the chat button and the phone key work for the person the page was sent to, even without the **Respond to pages** capability. It grants nothing else. Acknowledging from Home, answering other pages and resolving still need the capability (or the Responder role of the team).

> [!IMPORTANT]
> When you save a policy, and while you edit it, the editor lists the people it reaches who lack the **Respond to pages** capability. They are still paged and can acknowledge their own pages. Give them the capability or the team Responder role if they should also acknowledge from Home or resolve pages.

### The page timeline

Open a page to see what happened: which level was paged, which people, on which channel and whether the delivery worked, who declined or asked to escalate on a phone call, escalations (and whether the timer or a person caused them), levels skipped because nobody was on call, the acknowledgement and how it came in.

### Responders

A problem can have one **responder**: the person who handles it, shown next to the owning team on Home and on the problem. On-call sets it for you: the first person on call when the problem opens, then whoever acknowledges the page. It never replaces a responder somebody chose.

### Handing pages to GoAlert

If a level's schedule mirrors a GoAlert schedule you can also have the page raised in GoAlert and closed with it. When you attach the schedule, pick the **Alert service key**: a secret (Settings > Secrets) that holds the GoAlert service key. The picker lists only secrets you may use, which needs the global **Manage on-call** capability or the secret use permission (`secrets.secret-reference.operate`); a team manager without either sees an empty list and cannot send a secret to GoAlert. Two optional fields, **Alert priority** and **Escalation target**, are passed to the provider with the alert when it has a place for them (GoAlert has none, so they are added to the alert text). The key itself is never stored with the attachment or shown in the timeline. The GoAlert alert is closed when the page is acknowledged, resolved (also when its problem or incident resolves) or expires.

To point a mirrored schedule at another GoAlert connection, another schedule or another provider, edit it and change its **Source**. A mirrored schedule cannot become a built-in one.

### Automations

Triggers: *On-call changed* (once per handoff, override or edit), *Page opened*, *Page acknowledged*, *Page declined* (somebody declined in a phone call), *Page escalated* (with the reason: the timer or a request in a phone call), *Page expired*. Actions: *Page on-call for system* and *Assign problem to on-call*.

## Who may attach and refer

- Attaching a schedule to a system or group needs manage rights on it **and** read access to the schedule and policy.
- Attaching to a team needs you to manage the team, or the team administrator rule.
- A policy can only name schedules you can read, and teams you belong to or may read.
- A schedule or policy a team keeps private is hidden (its name) from system readers; who is on call is still shown.
