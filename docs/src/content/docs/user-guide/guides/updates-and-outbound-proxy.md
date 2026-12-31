---
title: Updates and outbound proxy
description: Keep Checkstack up to date, choose the release line, and route its outbound calls to the public internet through a proxy.
---

Checkstack can tell you when a newer release is available, and it can route the few calls it makes to the public internet through a proxy. This guide covers the daily update check, the release line and admin notifications (on the **Updates** tab of **Settings > About this installation**, `/settings/about/updates`), and the proxy for update checks and usage reports (on **Settings > Platform > Outbound network**, `/settings/outbound-proxy`).

You need the `updates.settings.manage` access rule for the update check and the `outbound-proxy.settings.manage` rule for the proxy. Both are part of the administrator role.

## The daily update check

Once a day, Checkstack asks GitHub for the releases of `enyineer/checkstack`. It compares the newest release on the chosen line with the version you are running and shows the result on the Updates page: **Up to date**, or **1.0.1 is available** with a link to the release notes.

- **Check for updates** - the daily check on or off. It is on by default; turn it off to stop the check entirely.
- **Release line** - which releases count. **Stable** considers released versions only (`v1.0.1`). **Release candidates (beta)** also considers prereleases (`v1.0.0-rc.7`).
- **Notify admins** - send one notification to platform admins when a newer release is available. A version is notified at most once, however often the check runs.

Click **Check now** to run the check immediately, for example after changing the release line. An unparsable running version, or a release line with no release, shows as **Unknown** rather than a false result.

When a check fails, the page keeps the result of the last successful one and says that the last check failed. The daily check retries a timeout, a network error, a rate limit or a server error up to twice.

The check sends nothing about your instance: it is a plain request for a public list of releases. That is why `DO_NOT_TRACK=1` does not affect it. To turn the check off from the environment instead, set:

```env
CHECKSTACK_UPDATE_CHECK=off
```

When this variable is set, the page says that your server administrator turned the check off, and **Check now** is disabled.

## Admin notifications

When a newer release is available and **Notify admins** is on, every user holding the `updates.settings.manage` rule (platform admins) receives one in-app notification, titled `Checkstack <version> is available`, with a link to the release notes. Like any alert type, it appears in **Settings > Personal > Notification settings** where each person can follow or mute it.

## The outbound proxy

**Settings > Platform > Outbound network** configures how Checkstack reaches the public internet. The proxy applies to every outbound download and call: file downloads, the update check and usage reports (when you opted in to usage reporting). It does not affect calls to internal services. The page also holds trusted certificates and download mirrors; see [Running in a corporate network](/checkstack/user-guide/guides/running-in-a-corporate-network/).

- **Proxy URL** - the proxy for outbound calls. The URL often carries credentials, so it is stored encrypted and never shown again; leave the field empty to keep the current value, or click **Clear** to remove the stored proxy.
- **Bypass proxy for** - a comma-separated list of hosts or domains that connect directly, without the proxy, for example `localhost, .internal`.

If no proxy is set here, Checkstack falls back to the standard environment variables, so a proxy configured for the whole container also works:

```env
HTTPS_PROXY=http://proxy.internal:3128
HTTP_PROXY=http://proxy.internal:3128
NO_PROXY=localhost,.internal
```

> [!NOTE]
> A proxy set in the page wins over the environment. The **Bypass proxy for** list exempts hosts from the proxy set in the page; the environment fallback uses the standard `NO_PROXY` list.
