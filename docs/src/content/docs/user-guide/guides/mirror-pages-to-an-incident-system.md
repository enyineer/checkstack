---
title: "Send on-call alerts to another tool"
description: "Open an incident in PagerDuty, Opsgenie or another system whenever a page opens, keep both in step and let an acknowledgement in either place stop the escalation."
---

If your team tracks incidents in another tool, Checkstack can **mirror every on-call page** to it. When a page opens, Checkstack opens an incident there; when somebody acknowledges, resolves or lets it expire in Checkstack, the incident follows. When somebody acknowledges or resolves the incident in the other tool, the page follows, and the escalation stops.

This is separate from mirroring a *schedule*: [Connect GoAlert schedules to on-call](/checkstack/user-guide/guides/connect-goalert/) reads WHO is on call, while paging sync reports WHAT happened to a page. You can use both.

## What you need

- A plugin for your incident system that is installed on your Checkstack (it contributes the system to the list in step 2).
- A **connection** for it under **Settings > Integrations** (URL and API key).
- The global **Manage escalation policies** right. Paging sync decides where the content of every page goes, so a team grant on a single policy is not enough.

## 1. Add the connection

Open **Settings > Integrations**, choose your incident system and add a connection. Use **Test connection**: a good result says it reached the system; a bad key or an unreachable system each give their own message.

## 2. Create a sync target

1. Open **Incidents > Paging sync**.
2. Under **Mirror pages to an incident system**, pick the **incident system** and the **connection**.
3. If the system lists services, pick the **service** the incidents are raised on, or keep **The provider's default**.
4. Give the target a name and choose **Create sync target**. **Test connection** checks it first.

From now on every page that opens is mirrored to this target. Use the **Mirroring** checkbox in the list to pause a target without losing it; pages that open while it is paused are not sent, and deliveries that were still waiting are skipped.

## What you see on a page

Open a page (**Incidents > On-call pages**). When it is mirrored, a **Mirrored to** section lists each target with the incident id and an **Open there** link, and says how delivery is going:

| State | Meaning |
| --- | --- |
| In sync | Every event of the page reached the system. |
| Waiting to retry | A delivery failed and will be retried; the reason is shown. |
| Gave up | A delivery failed 8 times. The timeline says which event, and why. Later events are still sent. |

Each failed attempt is also a line on the page **Timeline**, so a broken connection is never silent.

## Acknowledging in either place

- Acknowledge a page in Checkstack (the app, a chat button, a phone key press, Home): the incident is acknowledged.
- Acknowledge the incident in the other system: the page is acknowledged in Checkstack, credited to the Checkstack user that person maps to (by verified email, or a mapping an administrator set). If nobody maps, it is credited to the first person who was paged at the page's current level, so the escalation still stops. The timeline says it came from the external system.
- Resolving works the same way in both directions.

A change that came from one system is not sent back to it, but other targets are told.

## Troubleshooting

| You see | Cause |
| --- | --- |
| "There is no connection for this system yet" | Add a connection under Settings, Integrations first. |
| **Waiting to retry** with a 401 or 403 | The API key expired or lost its right. Update the connection; the waiting events are delivered on the next retry. |
| **Gave up** | The system was unreachable or rejecting for a long time. Fix the connection; events after the failed one are still sent, the failed event is not repeated. |
| An acknowledgement in the other tool did not stop the escalation | The incident was not created from a Checkstack page, or the page already ended. Check the page timeline. |
