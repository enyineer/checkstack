---
title: "Send on-call alerts to another tool"
description: Open an incident in PagerDuty, Opsgenie or another tool when an on-call alert opens, keep both in step, and acknowledge in either place.
---

If your team tracks incidents in another tool, Checkstack can **send every on-call alert there** as well. When an alert opens, Checkstack opens an incident in that tool. When somebody acknowledges or resolves the alert, or it ends without an answer, the incident follows. When somebody acknowledges or resolves the incident in the other tool, the alert follows, and the escalation stops.

This is separate from reading a *schedule* from another tool: [Connect GoAlert schedules to on-call](/checkstack/user-guide/guides/connect-goalert/) reads WHO is on call, while this guide sends WHAT happened to an alert. You can use both.

## What you need

- A plugin for your incident tool that is installed on your Checkstack (it adds the tool to the list in step 2).
- A **connection** for it under **Settings > Integrations** (URL and API key).
- The global **Manage escalation policies** right. The content of every alert goes to the other tool, so a team grant on a single policy is not enough.

## 1. Add the connection

Open **Settings > Integrations**, choose your incident tool and add a connection. Use **Test connection**: a good result says it reached the tool; a bad key or a tool that cannot be reached each give their own message.

## 2. Add the tool

1. Open **Incidents > Sync with other tools**.
2. Under **Send on-call alerts to another tool**, choose the **tool** and the **connection**.
3. If the tool lists services, choose the **service** the incidents are opened on, or keep **The tool's default**.
4. Enter a name and choose **Add tool**. **Test connection** checks it first.

From now on every on-call alert that opens is sent there. Use the **Sends alerts** checkbox in the list to turn a tool off without losing it. Alerts that open while it is off are not sent, and anything that was still waiting is skipped.

## What you see on an alert

Open an alert (**Incidents > On-call alerts**). When it was sent to other tools, the section **Sent to other tools** lists each one with the incident id and a link to open it there, and says how that is going:

| State | Meaning |
| --- | --- |
| In sync | Everything that happened to the alert reached the tool. |
| Waiting to retry | Something could not be sent and will be retried; the reason is shown. |
| Gave up | Something could not be sent 8 times. The timeline says what, and why. Later changes are still sent. |

Each failed attempt is also a line on the **Timeline** of the alert, so a broken connection is never silent.

## Acknowledging in either place

- Acknowledge an alert in Checkstack (the app, a chat button, a phone key press, Home): the incident is acknowledged.
- Acknowledge the incident in the other tool: the alert is acknowledged in Checkstack, in the name of the matching Checkstack user (by verified email, or the user an administrator chose). If nobody matches, it is in the name of the first person who was alerted at the current step, so the escalation still stops. The timeline says it came from the other tool.
- Resolving works the same way in both directions.

A change that came from one tool is not sent back to it, but the other tools are told.

## Troubleshooting

| You see | Cause |
| --- | --- |
| "There is no connection for this tool yet" | Add a connection under Settings, Integrations first. |
| **Waiting to retry** with a 401 or 403 | The API key expired or lost its right. Update the connection; what is waiting is sent on the next retry. |
| **Gave up** | The tool could not be reached, or refused, for a long time. Fix the connection; changes after the failed one are still sent, the failed one is not repeated. |
| Acknowledging in the other tool did not stop the escalation | The incident was not opened by Checkstack, or the alert already ended. Check the timeline of the alert. |
