---
title: Status pages
description: Public or internal pages built from health, incident, maintenance and announcement widgets, published under a slug or your own domain.
---

A status page tells the people who depend on your systems whether those systems are working, without giving them access to Checkstack itself. You build it from widgets, publish it, and it serves a read-only view at `/statuspage/view/<slug>` or on a custom domain.

## Where to find them

Status pages live under **Incidents > Status pages** (`/status-pages`). The list shows every page you may see with its state (**Published** or **Draft**), who can view it (**Public**, or **Signed-in users** for an internal page) and its address. Click a page's name to open its builder; the row actions open the public page, edit it or delete it. **New status page** and the edit actions appear when you may manage status pages, globally or through a team that owns the page.

## Creating a page

**New status page** opens a full-page editor at `/status-pages/new`. It asks only for what a page needs to exist:

- **Basics**: the title and the URL slug. The slug fills in from the title until you change it, and the editor shows the full public address the page will have once published.
- **Environments**: optionally limit the page to some environments. Leave it empty to show all of them.
- **Ownership**: the team that owns the page. You must pick one when you create pages through a team rather than with the global manage permission.

**Create status page** saves the page as an unpublished draft and opens its builder, where you add widgets, set who can view it and publish it. If something is missing, the save bar lists it and jumps to the field. Press Ctrl+S (Cmd+S on macOS) to create from the keyboard.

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

Saving keeps a draft; **Publish** makes the current draft live. You can limit a published page to some environments, require sign-in, and let visitors subscribe to updates by email.

The **Preview** beside the builder shows the saved draft with real data, exactly as the published page would show it. Static blocks follow every keystroke; a data block you added or changed since the last save says so until you click **Save draft**. The page header shows **unsaved changes** only when your edits differ from the saved draft.

The **Custom domain** and **Email subscribers** sections are not part of the draft. They are marked **Applies immediately** and take effect as soon as you change them, without **Save draft** or **Publish**.

**Link colour** is your brand colour. Pick it with the colour swatch or type a hex value such as `24409e`; it is stored as an HSL triple (`226 63% 38%`), which is also what the API takes. It colours the page's links and focus ring only. Buttons and status colours stay the same on every page, so a brand colour can never make a down system look healthy.

```text
/statuspage/view/acme                  the published page
/statuspage/view/acme/incident/<id>    one published incident
```

## Who can see and change a page

A page has no link to a system of its own: it follows the systems its widgets show. A team with any role on a shown system sees the page in the list. Editing the page needs the Editor role on **every** system its widgets show (or the global status page manage permission), so a page that shows two systems needs the role on both. When you add a widget for a new system, you need to be able to change that system, otherwise the save is refused. The builder's system pickers therefore list only the systems you can change, plus any the page already shows (so an existing choice stays visible and removable). A holder of the global status page manage permission sees every system. At the top of the builder you see who looks after the page ("via System Checkout (Payments, Editor)") and, if you cannot edit it, why and who to ask. A page whose widgets show only **Private** systems is hidden from everyone without a team role on one of them, and a page that shows no system uses only the grants given on it directly. The links are derived from the saved layout (the published layout once published) and refresh within about a minute when a group gains or loses a member. Publishing, custom domains and subscribers stay on the global publish permission.

## Building a page with the AI assistant

The AI assistant (and MCP clients such as Claude Code) can draft a page for you. Ask for what you want, for example "a public status page for the checkout systems with a banner, uptime and incidents". The assistant looks up the available widgets and your systems, then proposes the page. You see a summary (and, when it edits an existing page, a before and after of every change) and confirm it before anything is saved. It checks the whole draft first, so a missing slug, a slug in use or a widget setting the builder would refuse is reported before you confirm. The assistant never publishes a page: you publish it yourself, or ask for it as a separate step. It can only create or edit pages you could edit in the builder.

## Where to go next

- [Serve a status page on a custom domain](/checkstack/user-guide/guides/serve-a-status-page-on-a-custom-domain/)
- [Incidents](/checkstack/user-guide/concepts/incidents/) and [Maintenances](/checkstack/user-guide/concepts/maintenances/), which feed the event widgets.
