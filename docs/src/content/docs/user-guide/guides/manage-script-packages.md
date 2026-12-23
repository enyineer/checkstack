---
title: "Manage npm packages for scripts"
description: "Curate a pinned allowlist of npm packages, configure your registry, see where archives are stored, and watch per-host sync so scripts can import them everywhere."
---

Checkstack lets you maintain a global, admin-curated allowlist of npm packages that your TypeScript scripts can `import` in every script editor (automation `run_script` actions and inline-script health-check collectors). The central server is the only host that talks to your registry; it resolves and bundles the packages and distributes them to every core instance and satellite, so a script that imports an allowlisted package runs the same everywhere.

This guide covers the **Script packages** admin page. You need the `script-packages.script-packages.read` permission to see the Packages tab read-only: you can see the allowlist, install state, audit findings and where the archives are stored, but no control that changes anything. `script-packages.script-packages.manage` adds the controls (add, remove, enable, install now, audit now, registry and size settings). The Sandbox tab (the global script sandbox policy) has its own `script-packages.script-sandbox.manage` permission: a user who holds only that permission opens the page on the Sandbox tab.

## Open the Script packages page

Open **Settings > Platform > Script packages** (`/settings/script-packages`). The page covers install state, vulnerability audit findings, the package allowlist, the registry configuration, a summary of where the archives are stored, and per-satellite sync status.

## Add a package to the allowlist

Packages are pinned to an exact version (no ranges) so every host resolves an identical, reproducible tree.

1. In **Allowed packages**, start typing a package name (e.g. `lodash` or `@acme/utils`). A dropdown shows live matches from your configured registry; pick one to fill the name.
2. Choose a version. Picking a package auto-fills its latest version; the version field also suggests the package's other published versions, newest-first. You can type an exact version (e.g. `4.17.21`) by hand instead - versions are pinned (no ranges), and an invalid pin is flagged inline before you can add it.
3. Click **Add**.
4. Click **Install now** in **Install state** to resolve and distribute the set.

The name search and version lookup are proxied through the central server, so they reuse the same registry and auth token your installs use. A private registry works even though your browser can't reach it directly, and the auth token is never sent to the browser.

A script can then import it:

```ts
import groupBy from "lodash/groupBy";

export default async function (context) {
  const grouped = groupBy(context.trigger.payload.items, "status");
  return { count: Object.keys(grouped).length };
}
```

The script editor gives you autocomplete for installed packages as you type. As you type the import name itself, it suggests the installed package names - typing `import {} from "lod"` offers `lodash`. It also suggests the runtime built-ins that are always available without installing anything - the Node and Bun modules like `node:fs`, `node:crypto`, `bun`, and `bun:sqlite` - so typing `import {} from "node:"` lists the Node built-ins. Once a package name is in place, the editor fetches its type definitions on demand, so `import { debounce } from "lodash"` then offers `debounce` and the rest of lodash's API - even for packages whose types ship separately (the editor pulls in the matching `@types/...` automatically). Types refresh after the next install.

Toggle a package off to exclude it from the next install without deleting the entry; the trash icon removes it entirely. Re-run **Install now** after any change.

> [!IMPORTANT]
> Only lightweight, pure-JavaScript packages are supported. Install scripts are disabled by default (a security and size guardrail), so packages that need a postinstall step - native builds, or binary downloads like Puppeteer's Chromium - will not work. The admin page enforces a total-size cap (warns at 150 MB, blocks at 300 MB).

## Configure your registry

If your packages come from an internal registry or proxy (e.g. Artifactory), set the registry URL, any scoped-registry overrides, and an auth token. The token is encrypted at rest and never shown again or logged - the page only indicates whether one is configured.

The central server is the only host that contacts the registry. Satellites and additional core instances pull the resolved package archives from the central server, so an internally-reachable registry works even when satellites cannot reach it.

## Where the archives are stored

Resolved package archives are kept by the platform storage, not by this page. Under **Advanced**, **Where archives are stored** shows which adapter holds them (Postgres by default) and how big they are, and links to **Settings > Platform > Storage**. There you choose another adapter such as S3-compatible storage, move the archives with a verified copy, and clean up unused ones. See [Choose where Checkstack stores files](/checkstack/user-guide/guides/configure-storage/).

## Watch per-host sync

After an install, each core instance and satellite reconciles to the new package set by pulling only the archives it is missing. The **Satellite sync** section shows each satellite's status (`pending`, `syncing`, `ready`, or `error`). A satellite that cannot sync reports an error and its scripts fail clearly on a package import rather than silently using a stale set.

## Watch for vulnerabilities

Because allowlisted packages (and their transitive dependencies) run inside your scripts, a vulnerability published against an already-installed pinned version is a supply-chain risk. The **Vulnerability audit** section keeps an eye on this for you.

- A scheduled audit runs `bun audit` against the installed package tree once a day. It reports purely from the resolved lockfile against the advisory database - it never executes package code.
- Every finding is recorded and listed in the section, grouped by package with its severity, affected version range, and a link to the advisory. The card badge and the last-run summary show the headline counts by severity.
- Each vulnerability at **moderate, high, or critical** severity is a [problem](/checkstack/user-guide/concepts/problems/). Every holder of `script-packages.script-packages.manage` is notified once when it appears, once if it gets worse and once when an audit no longer finds it. A daily run that finds the same set sends nothing.
- Click **Audit now** to run an on-demand audit. The list refreshes automatically when the audit completes. If an install is running, the audit waits and retries on its next scheduled run.

When a finding appears, bump the affected package to a fixed version (or toggle it off) in the allowlist and re-run **Install now**, then **Audit now** to confirm the advisory is gone.

## Reclaim storage

As you change the allowlist over time, archives from superseded package sets pile up in storage and old package trees accumulate on each host's disk. Cleanup runs automatically once a day:

- Unreferenced archives are kept for the current package set plus the most recent previous set (for rollback), and only deleted after a 24-hour grace period so an in-flight sync is never disrupted.
- Run it on demand, and see the last result, in **Settings > Platform > Storage** under **Usage by feature**, next to the **script-packages** row.
- If an archive is ever missing from storage (for example after you switched adapters without moving the files), the next reconcile republishes it from the registry by itself.
