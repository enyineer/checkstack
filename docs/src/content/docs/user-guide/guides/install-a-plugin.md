---
title: "Install a plugin"
description: "Install a Checkstack plugin from npm, a GitHub release, or a tarball upload from the Plugins page."
---

Checkstack ships a runtime plugin manager (**Settings > Platform > Plugins**) that installs plugins from npm, GitHub releases, or direct tarball upload. This page walks you through using it. For the packaging mechanics behind each source (what plugin authors have to do), see [Plugin distribution and packing](/checkstack/developer-guide/architecture/plugin-distribution/).

## Install from the Plugins page

1. Open **Settings > Platform > Plugins** (`/settings/plugins`).
2. Click **Install plugin**.
3. Pick a tab:
   - **NPM** - paste the package name and (optionally) version + custom registry.
   - **Tarball upload** - drag-and-drop a `.tgz`.
   - **GitHub release** - owner / repo / tag, plus optional GitHub Enterprise fields.

   The tabs come from the install sources registered on your instance. A plugin can add its own (for example a company artifact store), and it appears as another tab.
4. Click **Preview install**. The platform fetches metadata and runs the compatibility check. The confirmation modal shows what will be installed, security warnings, and any blockers.
5. Type the plugin name to confirm, then click **Install**. When the install completes you return to the **Installed plugins** list.

## Upgrade a plugin

Install the new version the same way. Checkstack recognizes that the package is installed and shows "Upgrade ... from 1.0.0 to 1.1.0" before you confirm. The new version replaces the old one on every instance without a restart, and the plugin's data is kept. If it does not start, the old version keeps running and the message says why.

## Typical install failures

Failures surface inline in the modal (not the dreaded "Internal Server Error"). Common messages:

- `Package 'foo@latest' not found on the npm registry.`
- `GitHub release 'owner/repo@v1.0.0' not found. Verify the owner, repo, and tag…`
- `Plugin '@org/foo' requires @checkstack/backend-api@^2.0.0 but this platform has 1.5.0.`
- `Tarball for '@org/foo' is 73.4MB, which exceeds the 50MB platform limit.`

## Audit trail

The audit log of every install and uninstall (including in-flight failures across multi-instance deployments) is at **Settings > Platform > Plugins**, under **Events** (`/settings/plugins/events`).

## See also

- [Plugin distribution and packing](/checkstack/developer-guide/architecture/plugin-distribution/) - how plugin authors prepare a plugin so it can be installed here.
