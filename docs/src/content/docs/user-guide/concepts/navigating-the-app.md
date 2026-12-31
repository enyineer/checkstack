---
title: Navigating the app
description: A tour of the Checkstack interface - the sidebar, Starred and Recent, the top bar's environment and time range, breadcrumbs, the account menu and wall mode.
---

Every Checkstack page shares the same frame: a sidebar on the left, a top bar above the page and a breadcrumb row under it. This page walks through each part so you know where things are and how the environment and time range you pick follow you around.

## The sidebar

The sidebar lists seven areas: **Home**, **Systems**, **Monitors**, **Problems**, **Incidents**, **Explore** and **Automations**. The area you are in expands to show its pages. **Settings** sits at the bottom.

- **Starred** and **Recent** sit at the top. Star a system, incident, maintenance or dashboard with the **Star** button next to the page title; the pages you opened most recently appear under Recent.
- Below 1280 px wide the sidebar starts as a slim rail with an icon and a short label per area. Hover or focus an item to see its pages. Use the button at the bottom, or press `[`, to switch between the full list and the rail; Checkstack remembers your choice in this browser.
- Some areas show a count, for example the number of open incidents. **Home** shows how many systems in your Home scope have problems nobody has acknowledged yet, see [Home](/checkstack/user-guide/concepts/home/).

## The top bar

From left to right:

- **Search** (`Ctrl+K` / `Cmd+K`) finds pages, settings tabs, systems and commands. Each page appears once; commands are grouped under **Actions**, and an empty search lists your recent pages and commands before a few systems. No two commands share a keyboard shortcut.
- **Live / Paused** shows how fresh the data is ("Live · updated 8s ago"). Click it to pause updates and click again to resume. After the live connection dropped, it says "Stale" until the page has loaded its data again.
- **Environment** limits pages to one environment, such as production. The organization can set a default environment, and you can pick **Make this my default** in the picker to use your own.
- **Time range** appears on pages that show data over time, such as a dashboard. It includes the auto-refresh interval.
- **Assistant** opens the AI assistant beside the page (`Ctrl+J` / `Cmd+J`). It knows which page you are on, so you can ask "is anything wrong here?" without naming the system. A line above the message box shows the page it will send; click the cross to stop sending it. **Open full view** continues the conversation at `/assistant`. An open side panel (the Assistant or the tour) stays open as you move between pages, until you close it.
- The **bell** opens your notifications, and your **avatar** opens the account menu: **Settings**, a **Help** group (**Take the tour** and **Documentation**), **About this installation** and **Sign out**. The name and email at the top of the menu link to your profile. Notification preferences and appearance are pages under Settings > Personal.

The environment and time range are part of the page URL, so a link you share opens with the same selection. They also follow you: pick "Last 6 hours" on one dashboard and the next page that uses a time range starts there too.

## Keyboard and screen readers

The first Tab on any page reaches **Skip to content**, which jumps past the sidebar and top bar to the page itself. Every page has exactly one top-level heading, its title, and every on/off switch has a name a screen reader reads out.

On a narrow screen, a page's tabs stay in one row that scrolls sideways, and the active tab scrolls into view. In Settings, the search box doubles as the page picker: focus it with an empty query to list every settings page you can open.

Sign-in, sign-up and onboarding screens show only the Checkstack mark, without the sidebar and top bar, and the header button reads **Sign in**.

## Breadcrumbs

The breadcrumb row shows where a page sits, for example "Systems > Checkout API" (the page name is the system's own name). When you jump to another area from a link that offers it, the row also shows **Back to** the page you came from.

## Appearance

Theme (light, dark or automatic), compact density, the time zone used for charts and timestamps (your local time, UTC or a named zone) and reduce motion live on **Settings > Personal > Appearance** at `/settings/appearance`. Signed-in users' choices follow them across devices.

## Wall mode

Home and dashboards can run on a wall display; a dashboard in wall mode is read-only and shows only its title above the panels. Add `?kiosk` to the URL, for example `/dashboards/<id>?kiosk`, to hide the sidebar and top bar and switch to a dark theme that does not change your saved theme. A strip at the top shows the time and how fresh the data is. Press Esc to leave wall mode.
