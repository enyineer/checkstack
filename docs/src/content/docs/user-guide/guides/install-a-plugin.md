---
title: "Install a plugin"
description: "Install a Checkstack plugin from npm, a GitHub release, or a file from the Plugins page."
---

You add, upgrade and remove plugins under **Settings > Platform > Plugins**, while Checkstack runs. This page walks you through it. For the packaging mechanics behind each source (what plugin authors have to do), see [Plugin distribution and packing](/checkstack/developer-guide/architecture/plugin-distribution/).

## Install from the Plugins page

1. Open **Settings > Platform > Plugins** (`/settings/plugins`).
2. Click **Install plugin**.
3. Pick a tab:
   - **npm registry** - paste the package name and (optionally) version + custom registry.
   - **File upload** - choose the `.tgz` file of the plugin.
   - **GitHub release** - owner / repo / tag, plus optional GitHub Enterprise fields.

   The tabs come from the install sources your installation offers. A plugin can add its own (for example a company artifact store), and it appears as another tab.
4. Click **Preview install**. Checkstack gets the plugin and checks whether it works here. If it does not, you see why, and nothing can be installed.
5. Read what the plugin brings: its author, its license, whether it runs on your servers or in the browser, and whether it runs programs of its own while it is installed. A plugin can read and change all data in Checkstack, including secrets.
6. Type the plugin's name to confirm, then click **Install plugin**. No restart is needed. You return to the list of plugins.

### Private GitHub repositories and GitHub Enterprise

Checkstack reads the access token from an environment variable of the server and sends it to `api.github.com` only. For GitHub Enterprise, name your host as well:

```env
GITHUB_TOKEN_GHE=ghp_...
GITHUB_TOKEN_GHE_HOST=github.example.com
```

Then enter `GITHUB_TOKEN_GHE` as the token variable of the GitHub release. A token variable is `GITHUB_TOKEN` (used when you leave the field empty, with its host in `GITHUB_TOKEN_HOST`) or starts with `GITHUB_TOKEN_`.

## Upgrade a plugin

Install the new version the same way. Checkstack recognizes the plugin and asks "Upgrade ...?" with both versions: "Version 1.1.0 replaces 1.0.0." The new version replaces the old one on every server without a restart, and the plugin's data is kept. If it does not start, the old version keeps running and the list of plugins says why.

## Typical install failures

The page says in words why a plugin could not be fetched or installed. What the server reported is behind **Details**. Common messages:

- `Package 'foo@latest' not found on the npm registry.`
- `GitHub release 'owner/repo@v1.0.0' not found. Verify the owner, repo, and tag…`
- `It is made for a newer version of Checkstack. Update Checkstack, or install an older version of the plugin.`
- `Its internal name is already used by Foo.` Two plugins cannot share the internal name. If one replaces the other, uninstall the old one first and keep its data.
- `Tarball for '@org/foo' is 73.4MB, which exceeds the 50MB platform limit.`

## Audit trail

The audit log of every install and uninstall (on every server, with what went wrong) is at **Settings > Platform > Plugins**, under **Events** (`/settings/plugins/events`).

## See also

- [Plugin distribution and packing](/checkstack/developer-guide/architecture/plugin-distribution/) - how plugin authors prepare a plugin so it can be installed here.
