---
title: "Manage npm packages for scripts"
description: Choose which npm packages your scripts may import, install them on every server and satellite, use your own registry and get told about security problems.
---

Your TypeScript scripts can `import` the npm packages that an administrator allows, in automations and in health checks. Only the central server talks to the npm registry. It passes the packages on to every server and satellite, so a script runs the same everywhere.

This guide covers the **Script packages** admin page. You need the `script-packages.script-packages.read` permission to see the Packages tab without any control that changes something. `script-packages.script-packages.manage` adds the controls. The **Script safety** tab, which says what scripts may do on the servers, has its own `script-packages.script-sandbox.manage` permission: a user who holds only that permission opens the page on that tab.

## Open the Script packages page

Open **Settings > Platform > Script packages** (`/settings/script-packages`). While no package is allowed, the page shows only **Allowed packages**. Afterwards it shows, from top to bottom: **Installed**, **Allowed packages**, **Security check** and **More settings**.

If your company has its own npm registry, click **Use the npm registry of your company** before you add the first package.

## Allow a package

Every package has one exact version (no ranges), so every server installs the same files.

1. In **Allowed packages**, start typing a package name (e.g. `lodash` or `@acme/utils`). A list shows matches from your npm registry; pick one to fill the name.
2. Choose a version. Picking a package fills in its latest version; the version field also suggests the other published versions, newest first. You can also type an exact version (e.g. `4.17.21`).
3. Click **Add**.
4. Click **Install now** under **Installed**.

The name search and the version list go through the central server, so they use the same registry and access token as the installation. A private registry works even though your browser can't reach it directly, and the access token is never sent to the browser.

A script can then import it:

```ts
import groupBy from "lodash/groupBy";

export default async function (context) {
  const grouped = groupBy(context.trigger.payload.items, "status");
  return { count: Object.keys(grouped).length };
}
```

The script editor gives you autocomplete for installed packages as you type. As you type the import name itself, it suggests the installed package names - typing `import {} from "lod"` offers `lodash`. It also suggests the runtime built-ins that are always available without installing anything - the Node and Bun modules like `node:fs`, `node:crypto`, `bun`, and `bun:sqlite` - so typing `import {} from "node:"` lists the Node built-ins. Once a package name is in place, the editor fetches its type definitions on demand, so `import { debounce } from "lodash"` then offers `debounce` and the rest of lodash's API - even for packages whose types ship separately (the editor pulls in the matching `@types/...` automatically). Types refresh after the next install.

Switch a package off to leave it out of the next installation without deleting the entry. Removing a package asks first, because scripts that import it stop working after the next installation. Click **Install now** after any change.

> [!IMPORTANT]
> Only lightweight, pure-JavaScript packages are supported. **Do not run install scripts** is on by default, for safety, so packages that need a postinstall step - native builds, or binary downloads like Puppeteer's Chromium - will not work. The **Size limit** under **More settings** warns at 150 MB and refuses to install more than 300 MB, unless you change it.

## Use your own npm registry

If your packages come from an internal registry or proxy (e.g. Artifactory), open **More settings > npm registry** and enter its **Address** and, for private packages, an **Access token**. The token is encrypted and never shown again; the page only says whether one is saved. When you change the address to another host, enter the token again: a saved token is never sent to a new host.

Registries for single scopes such as `@acme` can be set through the API (`setRegistryConfig`). A scoped registry on the same host uses the same token. On another host it needs its own `authToken`:

```json
{
  "scopedRegistries": [
    {
      "scope": "@acme",
      "registryUrl": "https://npm.pkg.github.com/",
      "authToken": "<token>"
    }
  ]
}
```

The central server is the only host that contacts the registry. Satellites and other servers get the packages from the central server, so an internally-reachable registry works even when satellites cannot reach it.

## Where packages are stored

Packages are stored like all other files of Checkstack. **More settings > Where packages are stored** shows where they are (PostgreSQL by default) and how big they are, and links to **Settings > Platform > Storage**. There you choose another place such as S3-compatible storage, move the files and clean up unused ones. See [Choose where Checkstack stores files](/checkstack/user-guide/guides/configure-storage/).

## See the packages on satellites

After an installation, each server and satellite gets only the packages it is missing. One that cannot get them tries again by itself, and keeps using the packages it already has. **More settings > Packages on satellites** shows each satellite's status. A satellite that cannot install them reports an error and its scripts fail clearly on a package import rather than silently using a stale set.

## Watch for security problems

Allowed packages, and the packages they need, run inside your scripts. A security problem can become known long after you installed a version. **Security check** watches for this.

- Once a day, `bun audit` compares the installed packages with the public list of known security problems. It never runs code of a package. A change in **Allowed packages** counts only after you installed it.
- When a check cannot get an answer from the registry, the page shows the error and keeps the earlier findings.
- Every finding is listed with its package, severity, affected versions and a link to the details.
- Each finding of medium, high or critical severity is a [problem](/checkstack/user-guide/concepts/problems/). Every holder of `script-packages.script-packages.manage` is notified once when it appears, once if it gets worse and once when a check no longer finds it. A daily run that finds the same set sends nothing.
- Click **Check now** to check at once. The list updates when the check is done. While packages are being installed, a check does not start; the page says so.

When a finding appears, allow a fixed version of the package (or switch it off), click **Install now**, then **Check now** to confirm that the problem is gone.

## Reclaim storage

When you change the allowed packages, files of older versions stay in storage and on the disk of each server. Cleanup runs automatically once a day:

- The files of the current and of the previous installation are kept. Older ones are deleted when they are more than 24 hours old.
- Run it on demand, and see the last result, in **Settings > Platform > Storage** under **What is stored**, on the card of the script packages.
- If a file is ever missing from storage, the next installation gets it from the registry again by itself.
