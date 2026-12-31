---
title: "Connect GoAlert schedules to on-call"
description: "Connect a GoAlert instance, read one of its schedules into Checkstack, match its people to Checkstack users and send on-call alerts to a GoAlert service."
---

Checkstack can read a rotation that lives in [GoAlert](https://goalert.me) instead of building it again. A Checkstack schedule that **reads from** a GoAlert schedule shows who GoAlert puts on call, in the 14-day timeline, on system pages and in My tasks. The rotation stays in GoAlert; you keep editing it there.

## What you need

- A GoAlert instance that Checkstack can reach over HTTP(S) (tested with GoAlert 0.35).
- A GoAlert **API key** or a GoAlert **user** with a password. Read access to schedules is enough: use the role **User**, never Admin.
- The right to manage integrations (to add the connection) and on-call schedules (to add the schedule).

## 1. Create the connection

1. Open **Settings > Integrations**, choose **GoAlert** and add a connection.
2. Enter the **GoAlert URL**, for example `https://goalert.example.com`.
3. Pick how Checkstack signs in.

### Sign in with an API key (recommended)

A GoAlert GraphQL API key is bound to exactly one query, so Checkstack sends a single, fixed query for every read. Create the key with that query:

1. In GoAlert open **Admin > API Keys** and choose **Create**.
2. Set the role to **User** and an expiry you will remember to renew.
3. Paste the query from the information button of the **API key** field in the Checkstack connection form (the same text is in the setup guide on that page). It must match exactly.
4. GoAlert shows the token once. Paste it into the **API key** field. It is stored on the secrets platform and never shown again.

```text
query CheckstackOnCall($scheduleId: ID!, $start: ISOTimestamp!, $end: ISOTimestamp!, $after: String, $schedules: Boolean!, $shifts: Boolean!) { ... }
```

### Sign in with a username and password

Create a GoAlert user with the **User** role and basic sign-in, then enter its username and password. This works only when password sign-in is turned on in GoAlert. Checkstack signs in for each read; for an instance that uses single sign-on only, use an API key.

Use **Test connection**. A good result reads "Connected. N schedules visible." A bad key, a key created for a different query, a wrong password and an unreachable instance each give their own message.

## 2. Read a schedule from GoAlert

1. Open **Incidents > On-call schedules** and choose **New on-call schedule**.
2. In **Source**, choose **Read from GoAlert**, choose the connection, then the GoAlert schedule. The name defaults to the GoAlert schedule's name.
3. Choose an owning team (if you are not a global manager), set the time zone the timeline is drawn in, and create the schedule.

The schedule has no layers or overrides in Checkstack: the rotation is GoAlert's. Attach it to systems, groups and teams like any other schedule.

> [!NOTE]
> GoAlert computes shifts from now on only. The timeline shows who is on call from the moment you open it; past shifts are not shown. The current handoff times are rounded to the minute.

## 3. Match people to Checkstack users

A schedule can only alert people when each person on it is a Checkstack user. Checkstack matches each GoAlert person to a user:

1. By the user an administrator **chose by hand**, which always wins.
2. By **verified email**: the person's GoAlert email equals the email of exactly one Checkstack user whose address is **verified**. Unverified and placeholder addresses never match, and an address that two users share matches nobody.

Open the schedule and look at **People**. Everyone in the next 30 days is listed, people without a Checkstack user first. Choose a user next to a person, or remove the choice with the cross. The choice counts for every schedule that reads through the same GoAlert connection, so it needs a role that lets you manage all on-call schedules.

Until a person has a Checkstack user they appear by name in the timeline but cannot be alerted. To see why an email did not match, check that the user's email is verified under **Settings > Users**.

## 4. Send on-call alerts to a GoAlert service (optional)

Checkstack can also open an alert in a GoAlert service and let GoAlert notify people. For that, add a **Generic API** integration key to the GoAlert service (in GoAlert: the service, **Integration Keys**, type **Generic API**) and use that key as the service on the escalation step. Checkstack sends the id of the on-call alert as the dedup key, so the same on-call alert never opens a second one in GoAlert, and closes it when the on-call alert is resolved.

GoAlert's generic API has no priority, severity or link fields, so Checkstack adds to the alert text: the severity, the optional **Alert priority** and **Escalate to** you set when adding the schedule to a system, and a link back to the on-call alert.

The integration key is sent as a bearer token to GoAlert's generic API and never put in a URL. It can only create and close alerts of that one service.

## Troubleshooting

| You see | Cause |
| --- | --- |
| "GoAlert rejected the API key" | The key expired, was revoked or belongs to another instance. Create a new one. |
| "The GoAlert API key was created for a different query" | The key was created with other query text. Create it again with the exact query from the connection form. |
| "GoAlert refused the username or password" | Wrong credentials, or password sign-in is off on that instance. |
| "Could not reach GoAlert" | The URL is wrong or a firewall blocks Checkstack. Check the URL and the outbound proxy settings. |
| A person shows "No Checkstack user" | Their GoAlert email is empty or does not equal a verified Checkstack email. Choose their user by hand. |
