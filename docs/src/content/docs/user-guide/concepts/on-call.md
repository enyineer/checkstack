---
title: On-call
description: Schedules, rotations, overrides, escalation policies and on-call alerts, so you know who answers for a system now, who is alerted and who is next.
---

On-call answers one question: who do I reach about this system right now? A schedule says who is on call and when, an escalation policy says who is alerted next when nobody answers, and an attachment ties both to a system, a system group or a team. The answer shows on the system's page, on the groups table, on a team's page and in your own My tasks on Home.

On-call lives under **Incidents > On-call schedules** in the sidebar (`/oncall`). Escalation policies are next to it under **Incidents > Escalation policies**.

## Schedules

A schedule has a name, a time zone and one or more **layers**. Layers stack: the first layer has the highest priority and wins wherever it has coverage, the layers below fill the gaps.

A layer holds:

- **People in rotation order.** The first person is on call first, then the next, and so on around the list.
- **How often it rotates.** Every N hours, days or weeks, handing over at a time of day you choose (for example Mondays at 09:00). Handoffs follow the clock of the schedule's time zone, so they stay at 09:00 across a daylight saving change. That also holds for shifts in hours that divide a day evenly, such as 8 or 12 hours. Other lengths, such as 5 hours, have no fixed times of day and move by an hour with the clocks.
- **Everyone on call together.** Turn this on and nobody rotates: all the people are on call at the same time.
- **Windows.** Limit a layer to weekly windows such as weekdays 09:00 to 17:00, or nights 22:00 to 06:00. Outside its windows the layer has no coverage and the layers below show through.

A common setup is two layers: a business-hours layer with the people who work days, and an always-on layer below it for nights and weekends.

### When somebody leaves

When a person is deleted, they are taken out of every rotation, override and escalation step. Whoever is on call at that moment keeps the shift, and the others follow in the same order; if the deleted person was on call, the next one takes over. A deleted team is taken out of every escalation step. The team that owns the schedule or policy gets a message (without an owning team: everybody whose role may manage it), and the message says when a rotation has nobody left or a step alerts nobody.

### Overrides

An override puts one person on call for a period instead of the rotation: a swap, a day off, someone covering a gap. Overrides win over every layer. When two overrides overlap, the newer one wins. In the editor choose **New override**, pick who covers and either a preset ("Starting now, for 8 hours") or an exact start and end. Overrides apply right away; they are not part of the unsaved changes of the editor.

### The 14-day timeline

The list of schedules shows who is on call on each one right now, and so does the line under the title of a schedule.

The schedule editor shows 14 days, starting today: one row per layer and a final row with the result. A line marks now, and the days are in the schedule's time zone. It updates as you edit, before you save, so you can check a rotation before it matters.

### Reading a schedule from another tool

A schedule can also **read** a rotation that lives in another tool, such as GoAlert, instead of defining layers here. Checkstack reads who is on call from that tool and matches each person to a Checkstack user by verified email (or the user an administrator chooses by hand). See [Connect GoAlert schedules to on-call](/checkstack/user-guide/guides/connect-goalert/). To open a matching incident in another tool for every on-call alert, see [Send on-call alerts to another tool](/checkstack/user-guide/guides/mirror-pages-to-an-incident-system/).

## Attaching on-call

A schedule only answers for what it is attached to. Open the schedule and use **Attached to** to add:

| Target | Who may add it |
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

A policy is an ordered list of **steps**. Each step names who it alerts (a schedule, a person or a team) and how long to wait for an answer before the next step. All steps can repeat a number of times when nobody answers.

The editor and the system page add the waits up for you, so with waits of 5 and 10 minutes the times read "At once", "5 min later" and "15 min later". A step that has nobody on call is skipped without waiting.

When you attach a schedule you may also attach a policy. Without a policy there is one step: the schedule itself.

| Target in a step | Alerts |
| --- | --- |
| Schedule | Whoever is on call on it right now |
| Person | That person |
| Team | Every member of the team |

### Which problems alert

A policy alerts for every problem unless you narrow it. In the editor, under **Which problems alert**:

| Setting | Choices | Default |
| --- | --- | --- |
| Minimum severity | Every problem, Warning and critical, Critical only | Every problem |
| Kinds of problems | All kinds, or Only some (picked from the [problem kinds](/checkstack/user-guide/reference/problem-kinds/) installed on your instance) | All kinds |

**All kinds** includes kinds added by plugins you install later. A kind whose plugin you removed stays on the policy, shown as unknown, until you take it off.

A problem that does not qualify stays a normal notification: nobody is called and no on-call alert is opened. The person on call still becomes its responder, as with a schedule without a policy. The policy list, the on-call card of a system and the problem page say that the policy is narrowed.

The rule decides only what Checkstack alerts for on its own:

- A problem that gets worse alerts at the moment it reaches the minimum. When you choose a minimum above **Every problem** and somebody is already handling the problem, it still alerts when it gets worse after they took it.
- An open alert stays open when its problem becomes less severe. It resolves with the problem.
- **Alert the people on call** and the automation action are never filtered.
- When you widen a policy, open problems that now qualify and started in the last 24 hours are alerted within about a minute. A problem that somebody took over (acknowledged its alert or became its responder) and that did not get worse since is left alone, and a problem that already had an alert is not alerted again.

The policy that counts is the effective one: the system's, else its group's, else its team's.

A schedule from another tool is filtered the same way, because the Checkstack policy decides first: a filtered problem creates no on-call alert, so nothing is sent to GoAlert or mirrored to the other tool. What that tool alerts for on its own is set up there.

## Where you see it

- **System page:** the right rail shows who is on call now and who is next, and where the answer is inherited from.
- **Groups table** (Systems > Groups): an **On call** column.
- **Team page** (Settings > Teams and access): an **On call** card.
- **My tasks** on Home: a task for every system you are on call for right now.

If a read fails, the card says it could not be loaded; it never shows an empty "nobody" for a failure. If you may not read on-call data at all, the cards are hidden.

## Who may do what

On-call has two resource types, **schedules** and **escalation policies**, each with a right to read and a right to manage. Both are team-scopable: a team that owns a schedule manages it without a global role. The **View on-call** capability lets someone see who is on call and the schedules; **Manage on-call** lets them build schedules and policies. See [Teams and access](/checkstack/user-guide/concepts/teams-and-access/).

## Moving from "On-Call" contact labels

Earlier versions treated a system contact labeled "On-Call" as the person on call. When you upgrade, every system with such user contacts gets a schedule named "<system> on-call" with one always-on layer holding those people (all on call together), a policy with one step, and an attachment to the system. Nothing is lost: the contacts and their labels stay as they were. The migrated schedules have no owning team yet; add one in the schedule's access settings.

Contacts no longer decide who is on call. Edit the schedule instead.

## On-call alerts and escalation

An **on-call alert** goes to the people on call and must be acknowledged. It is more than a notification:

- It is **critical** and bypasses quiet hours and digests, even when you turned the critical bypass off. It goes to every channel you use, including phone calls, whatever you chose under [What each channel receives](/checkstack/user-guide/concepts/notifications/#what-each-channel-receives). A message **about** an alert that is stuck ("Nobody answered an on-call alert", sent to the owning team) also reaches a phone that only takes on-call alerts, but it waits for quiet hours.
- It carries an **Acknowledge** button (Slack, Discord, Telegram) and, in a phone call, a key press.
- It **escalates**: when nobody acknowledges within the time of the step, the next step of the policy is alerted. After the last step the policy starts again as many times as it says. Then the alert ends as **Nobody answered**, and the team that owns the system is told.
- It **does not wait for people who were not told**: when no channel outside Checkstack reached anybody of a step, the next step follows after at most 2 minutes, and the timeline says so. The last step of the policy keeps its time. When a channel failed (rather than nobody having one), a repeat of the whole policy also keeps its time, so an outage of the channel does not use up the repeats.
- A **phone call that fails** can end the wait at once: when every channel of everybody at a step has failed and at least one of the failures is a phone call, the next step starts right away and the timeline says **Nobody could be reached, so the next step started early**. A call that rang unanswered, found the line busy or was picked up does not count, and neither does a channel that is still sending. The last step and the repeats of the policy keep their time.
- It can **escalate early from a phone call**. A call flow can offer an Escalate key: pressing it alerts the next step at once, and **Decline** only records that you declined. See [What the outcome cards do](/checkstack/user-guide/concepts/call-flows/#what-the-outcome-cards-do).

A phone call speaks the language of the [call flow](/checkstack/user-guide/concepts/call-flows/#languages) it runs, so a step or team can call in German by choosing a German flow.

### When an on-call alert opens

- **A problem opens** on a system whose effective attachment has an escalation policy (the system's, else its group's, else its team's), and the policy [alerts for it](#which-problems-alert). A problem that gets worse and only then qualifies alerts at that moment. A problem that is muted or silenced by maintenance alerts nobody while it is silenced; when the mute ends and the problem is still there, the alert opens then. A problem that comes back after it was over alerts again. With a schedule but no policy nobody is alerted, but the person on call becomes the problem's responder.
- **Someone presses Alert the people on call** on a system page, a problem or an incident. Checkstack asks first and names who is alerted, for which system, and who is next. On an incident with several affected systems that have somebody on call, you choose the system. No alert is sent for a problem that has already resolved. This needs the **Respond to on-call alerts** capability (or the Responder role of a team on the system) and works with a schedule alone.
- **An automation** runs the action *Alert the people on call for a system*.

There is one open alert per system and problem: a second problem on the same system opens its own alert, the same problem never opens two at a time.

If the schedule of a step cannot be read (another tool is down), the next step is alerted instead, and Checkstack goes back to the missing step before the alert ends. While nobody else is left to alert it tries again every minute for up to a day, and tells the team that owns the system.

### Answering

Acknowledge the alert itself (**Incidents > On-call alerts**), press the chat button or the phone key, or use **Acknowledge** on Home. Escalation stops, the alert says that you are handling it, you become the problem's **responder**, and the system shows as acknowledged on Home. If the problem recovers, its alerts resolve by themselves.

Answering one alert never answers another alert of the same system. **Acknowledge** on Home does: it answers every alert of the system that is open at that moment and that you may answer.

Being alerted is enough to acknowledge **that alert**: the Acknowledge button, the chat button and the phone key work for everyone the alert was sent to, even without the **Respond to on-call alerts** capability. It grants nothing else. On Home it covers the alerts sent to you. Answering other alerts and resolving still need the capability (or the Responder role of the team).

> [!IMPORTANT]
> When you save a policy, and while you edit it, the editor lists the people it alerts who lack the **Respond to on-call alerts** capability. They are still alerted and can acknowledge the alerts sent to them. Give them the capability or the team Responder role if they should also answer other alerts or resolve alerts. It also lists the people no channel outside Checkstack reaches: nothing is set up or confirmed, or they switched every channel off. An alert to them only appears in the app. The schedule editor shows the same for the people of its layers, and Home counts the systems concerned as a [coverage gap](/checkstack/user-guide/concepts/home/#coverage-gaps).

### When phone calls fail

Checkstack checks the active phone provider every five minutes without calling anybody, and also learns from every call. While the provider cannot place calls, the [problem](/checkstack/user-guide/reference/problem-kinds/) **Phone calls are not working** is open and administrators of the phone provider are told on their other channels, never by phone. The provider settings show the reason and a **Test** button.

An alert call that fails is recorded on the alert's timeline with the reason. The other channels of the same person deliver as usual. A busy line or a refused call is dialed again, up to three times. When the provider rejects the sign-in or is set up wrong, the number is not dialed again, so one alert never causes repeated wrong sign-ins; when the provider cannot be reached, there is one redial. When a call has failed for good and nobody at the step can be reached on any channel, the next step starts early.

Many providers ignore the check that does not call anybody. If yours neither signs in nor answers it, the settings say **The provider didn't answer the check. Place a test call to be sure.** The check alone does not open the problem then; a failed call does.

### The timeline

Open an on-call alert to see which step it is on, and what happened: which step was alerted, which people, on which channel and whether the delivery worked (for a phone call: whether somebody picked up), who declined or asked to escalate on a phone call, escalations (and whether the timer or a person caused them), steps skipped because nobody was on call or the schedule could not be read, the acknowledgement and how it came in.

### Responders

A problem can have one **responder**: the person who handles it, shown next to the owning team on Home and on the problem. On-call sets it for you: the first person on call when the problem opens, then whoever acknowledges the alert. It never replaces a responder somebody chose.

### Sending alerts to GoAlert

If the schedule of a step comes from GoAlert you can also have the alert opened in GoAlert and closed with it. When you add the schedule to a system, choose the **Alert service key**: a secret (Settings > Secrets) that holds the GoAlert service key. The picker lists only secrets you may use, which needs the global **Manage on-call** capability or the secret use permission (`secrets.secret-reference.operate`); a team manager without either sees an empty list and cannot send a secret to GoAlert. Two optional fields, **Alert priority** and **Escalate to**, are sent with the alert when the other tool has a place for them (GoAlert has none, so they are added to the alert text). The key itself is never stored with the attachment or shown in the timeline. The GoAlert alert is closed when the on-call alert is acknowledged, resolved (also when its problem or incident resolves) or ends without an answer, also when the system uses another schedule by then or was deleted. If GoAlert cannot be reached, Checkstack tries again for a while; when it gives up, the timeline asks you to close the alert there yourself.

To read a schedule from another connection, another GoAlert schedule or another tool, edit it and change its **Source**. It cannot become a schedule built in Checkstack.

### Automations

Triggers: *On-call changed* (once per handoff, override or edit), *On-call alert opened*, *On-call alert acknowledged*, *On-call alert declined* (somebody declined in a phone call), *On-call alert escalated* (with the reason: the timer or a request in a phone call), *On-call alert expired* (nobody answered). Actions: *Alert the people on call for a system* and *Assign the problem to whoever is on call*.

## Who may attach and refer

- Attaching a schedule to a system or group needs manage rights on it **and** read access to the schedule and policy.
- Attaching to a team needs you to manage the team, or the team administrator rule.
- A policy can only name schedules you can read, and teams you belong to or may read.
- A schedule or policy a team keeps private is hidden (its name) from system readers; who is on call is still shown.
