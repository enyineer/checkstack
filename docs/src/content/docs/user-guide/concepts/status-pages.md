---
title: Status pages
description: Public or internal pages built from health, incident, maintenance and announcement widgets, published under a slug or your own domain.
---

A status page tells the people who depend on your systems whether those systems are working, without giving them access to Checkstack itself. You build it from blocks, publish it, and it serves a read-only view at `/statuspage/view/<slug>` or on a custom domain.

## Where to find them

Status pages live under **Incidents > Status pages** (`/status-pages`). The list shows every page you may see with its state (**Published** or **Draft**), who can view it (**Public**, or **Signed-in users** for an internal page) and its address. Click a page's name to open its builder; the row actions open the public page, edit it or delete it. **New status page** and the edit actions appear when you may manage status pages, globally or through a team that owns the page.

## Creating a page

**New status page** opens a full-page editor at `/status-pages/new`. It asks only for what a page needs to exist:

- **Basics**: the title and the address. The address fills in from the title until you change it, and the editor shows the full public address the page will have once published.
- **Environments**: optionally limit the page to some environments. Leave it empty to show all of them.
- **Ownership**: the team that owns the page. You must pick one when you create pages through a team rather than through a role that lets you manage all status pages.

**Create status page** saves the page as an unpublished draft and opens its builder, where you add blocks, set who can view it and publish it. If something is missing, the save bar lists it and jumps to the field. Press Ctrl+S (Cmd+S on macOS) to create from the keyboard.

## Building a page

The builder lists the page's blocks in order. Add a block from **Add a block**, give it an optional heading and set it up:

| Widget | What it shows |
|--------|---------------|
| **Status banner** | One overall status for the systems you pick. |
| **System health**, **Group status**, **Uptime history** | Current status per system or group, and uptime over time. |
| **Incidents** and **Scheduled maintenance** | Open and recent incidents or maintenance windows for the systems or groups you pick. |
| **Announcements** | Active announcements visible to everyone (not the signed-in-only ones). |
| **Text**, **Heading**, **Links**, **Image / logo**, **Divider** | Static content. |

Announcements are written in **Settings > Organization > Announcements** (`/settings/announcements`), not in the builder. The announcements block links there with **Manage announcements**.

The builder has five sections: **Blocks**, **Page** (title, address, visibility, link color, logo and environments), **Custom domain**, **Email updates** and **Access**.

**Save changes** keeps your blocks as a draft that visitors do not see. **Publish** makes them public, and later **Publish changes** does the same for every edit. The state next to the page's title says where you are: **Draft**, **Published** or **Changes not published**. Everything in **Page** applies to a published page as soon as you save it.

To hide a published page again, open the **...** menu at the top and choose **Take offline**. Visitors then see a not found page until you publish it again.

You can limit a published page to some environments, require sign-in, and let visitors subscribe to updates by email.

The **Preview** beside the builder shows the saved draft with real data, exactly as the published page would show it. Static blocks follow every keystroke; a data block you added or changed since the last save says so until you click **Save changes**. On a small screen, switch between **Edit** and **Preview** at the top. The bar at the bottom says whether you have unsaved changes.

The **Custom domain** and **Email updates** sections are not part of the draft. They take effect as soon as you change them, without **Save changes** or **Publish**.

**Link color** is your brand color. Pick it with the color swatch or type a hex value such as `24409e`; it is stored as an HSL triple (`226 63% 38%`), which is also what the API takes. It colors the page's links and focus ring only. Buttons and status colors stay the same on every page, so a brand color can never make a down system look healthy. A color that would be hard to read on the page's background is made lighter or darker until it is readable.

```text
/statuspage/view/acme                  the published page
/statuspage/view/acme/incident/<id>    one published incident
```

## What visitors see

Visitors need no account and see only what you published. An administrator can close all status pages for people who are not signed in under **Settings > Organization > Teams and access > Visitors**; visitors are then asked to sign in. Every system has one status, with a word and a sign of its own:

| Status | Meaning |
|--------|---------|
| **Operational** | It works. |
| **Degraded performance** | It works, but not as well as it should. |
| **Partial outage** | Some of the systems are down. |
| **Major outage** | It is down. |
| **Maintenance** | Planned work is going on. |
| **No data** | Nothing has been measured yet, or Checkstack cannot read the open incidents and maintenances right now. A known problem still shows. |

The status comes from your health checks, open incidents and maintenances, including those of a system it depends on. Internal signals do not change it: a missed SLO, an anomaly, a log, metric or trace alert, or a failed automation stays inside Checkstack. So a system can read **Degraded, SLO missed** for your team while visitors see **Operational**, because the service works and only your own target is missed. If something visitors should know about is not covered by a check, open an incident.

If a visitor subscribes by email, they get a mail with a link to confirm the address, and the page tells them whether the link worked. An email about a status change says only what the page shows: the name you gave the system and whether it is down, degraded or fine again. The check, the environment and the error stay inside. Every update links to this status page, on its own domain when that is verified.

The mails say no more than the page does. Subscribers never get the text of an update that only signed-in users may read (if it also started, completed, resolved or reopened something, they are told that alone), and they hear nothing about an incident or maintenance marked **Private**.

Somebody who already gets mails can choose other kinds of updates or other systems by subscribing again. The new choice counts after they open the link in the mail that follows, so nobody else can change it for them.

Mails go out in the background, one per subscriber. If the mail server does not answer, Checkstack tries again for about 17 minutes. Subscribers never get a mail about a **Private** incident or maintenance.

You can show a public status page inside your own website with a frame:

```html
<iframe src="https://checkstack.example.com/statuspage/view/public" title="Service status" width="100%" height="600"></iframe>
```

The rest of Checkstack refuses to be framed by another site.

## Who can see and change a page

A page has no link to a system of its own: it follows the systems its widgets show. A team with any role on a shown system sees the page in the list. Editing the page needs the Editor role on **every** system its widgets show (or a role that lets you manage all status pages), so a page that shows two systems needs the role on both. When you add a widget for a new system, you need to be able to change that system, otherwise the save is refused. The builder's system pickers therefore list only the systems you can change, plus any the page already shows (so an existing choice stays visible and removable). With a role that lets you manage all status pages you see every system. At the top of the builder you see who looks after the page ("via System Checkout (Payments, Editor)") and, if you cannot edit it, why and who to ask. A page whose widgets show only **Private** systems is hidden from everyone without a team role on one of them, and a page that shows no system uses only the grants given on it directly. The links are derived from the saved layout (the published layout once published) and change at once when a group gains or loses a member. Publishing, custom domains and subscribers stay on the global publish permission. So do changes that show a published page to more people: making it public, showing more environments, turning on email updates and no longer asking subscribers to confirm their address. Any editor of the page can do the opposite.

You can only add what you can see yourself: a block for a group is refused while the group has a system that is hidden from you. In the preview, an unpublished block that shows something you cannot see has no data.

## Building a page with the AI assistant

The AI assistant (and MCP clients such as Claude Code) can draft a page for you. Ask for what you want, for example "a public status page for the checkout systems with a banner, uptime and incidents". The assistant looks up the available widgets and your systems, then proposes the page. You see a summary (and, when it edits an existing page, a before and after of every change) and confirm it before anything is saved. It checks the whole draft first, so a missing slug, a slug in use or a widget setting the builder would refuse is reported before you confirm. The assistant never publishes a page: you publish it yourself, or ask for it as a separate step. It can only create or edit pages you could edit in the builder.

## Where to go next

- [Serve a status page on a custom domain](/checkstack/user-guide/guides/serve-a-status-page-on-a-custom-domain/)
- [Incidents](/checkstack/user-guide/concepts/incidents/) and [Maintenances](/checkstack/user-guide/concepts/maintenances/), which feed the event widgets.
