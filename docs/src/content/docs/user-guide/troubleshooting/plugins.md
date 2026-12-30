---
title: "Plugin troubleshooting"
description: "Fixes for plugin install, upgrade, and uninstall problems - registry errors, version mismatches, install-script warnings, and what happens to your data."
---

This page covers the failure modes you hit while installing, upgrading, or removing plugins on **Settings > Platform > Plugins**. For the install walkthrough see [Install a plugin](/checkstack/user-guide/guides/install-a-plugin/).

Most messages end with a code such as `[CSP709]`. The code is explained, with the fix, on [Boot rules and errors](/checkstack/developer-guide/reference/boot-rules/); the Plugins page links to it.

## A plugin is listed but does not run

A plugin you installed never keeps Checkstack from starting. When one fails, it is left out together with the plugins that need it, and everything else runs. **Settings > Platform > Plugins** shows "Not running" with the reason, and what the server reported behind **Details**. Its data is untouched. Install a version that works, or fix what the reason names; plugins that only waited for another one start by themselves.

## Install fails

### Symptom: "Tarball exceeds maximum size"

The plugin tarball is larger than the platform's 50 MB ceiling.

**How to verify** - the error message includes the actual size.

**Fix** - this limit is hardcoded; there is no env var or UI knob. Ask the plugin author to slim the package (typically by adding a tighter `files` field to `package.json` so dev artifacts aren't shipped). If you control the plugin, repack with `bunx @checkstack/scripts@latest plugin-pack` after pruning.

### Symptom: "Failed to peek tarball"

The uploaded `.tgz` is corrupted or missing the required `package.json`/`checkstack` metadata.

**Fix**:

1. Re-download or re-pack the artifact.
2. Confirm the package was packed with `bunx @checkstack/scripts@latest plugin-pack` (not `bun pm pack` directly). The pack CLI validates the `checkstack` metadata block before producing the tarball.

### Symptom: npm install fails with `404 Not Found`

The npm registry doesn't have the package at the requested version.

**Fix**:

1. Double-check the package name and version spelled on the Install plugin page.
2. If the package lives on a private registry, enter it in the **Registry URL (optional)** field on **Settings > Platform > Plugins > Install plugin** (`/settings/plugins/install`).
3. Confirm the version actually exists with `npm view @org/pkg versions`.

### Symptom: GitHub install can't reach the release

The GitHub installer fetches a release asset by URL. Failures here are almost always network or auth.

**Fix**:

1. Check the Checkstack container can reach `https://api.github.com`, `https://github.com` and `https://objects.githubusercontent.com` outbound.
2. For private repos, the release asset must be accessible without auth, or you must name the environment variable that holds a GitHub token in the **Token env var name** field of the GitHub release tab on **Settings > Platform > Plugins > Install plugin** (`/settings/plugins/install`). The variable must be `GITHUB_TOKEN` or start with `GITHUB_TOKEN_`; a token under any other name is refused, so rename the variable.
3. For GitHub Enterprise, name the host the token belongs to in a second variable with `_HOST` at the end, for example `GITHUB_TOKEN_GHE_HOST=github.example.com` for the token in `GITHUB_TOKEN_GHE`. Without it, Checkstack does not send the token to your host. See [Private GitHub repositories and GitHub Enterprise](/checkstack/user-guide/guides/install-a-plugin/#private-github-repositories-and-github-enterprise).
4. Verify the release URL points to a `.tgz` asset, not a source archive.

### Symptom: install warns about install scripts

The plugin's `package.json` sets `checkstack.allowInstallScripts: true`. The platform refuses to silently run lifecycle scripts (`preinstall`, `postinstall`, ...) - it shows a warning and asks for explicit confirmation.

**Fix** - read the plugin's docs/source to confirm what the script does. If you trust it, confirm the install. If you don't, don't install. This warning is loud on purpose; install scripts run with the same permissions as the Checkstack process.

### Symptom: "Plugin signature could not be verified"

Reserved for a future signed-plugin flow. Current installs do not require signatures, so if you see this you're on a build that has signature enforcement turned on - install from a trusted source that signs releases. There is no signature setting in the settings pages; enforcement comes from the build you run.

## Version compatibility

Checkstack follows semantic versioning from 1.0. A breaking change to a package is a major bump, and a breaking change to an API contract ships as a new contract version next to the old one.

| Situation | What to do |
|-----------|------------|
| Install is refused with "It needs Checkstack ..., and this is ..." | The plugin declares (`checkstack.engines`) the Checkstack releases it works with and yours is outside them. Install a version of the plugin built for your release, or upgrade Checkstack. Nothing of the plugin was installed or migrated. |
| An installed plugin is missing after an upgrade, with a failed load event on the plugin manager's Events page | The upgrade moved the platform outside the plugin's `checkstack.engines` range. The platform skipped the plugin (and any plugin that needs it) before running its migrations and kept booting. Update the plugin to a version that supports the new release. |
| Plugin built against a newer core API | Update the core first; plugins generally tolerate newer cores within the same major version. |
| Plugin built against a much older core | Update the plugin. Plugins built for pre-v1.0 cores have no compatibility guarantee. |
| Bundle install with mixed versions | The pack CLI emits a single bundle manifest with one primary version; if a sibling is mismatched, repack the bundle. |

> [!IMPORTANT]
> A major bump of a package can break plugins built against it. Read the changelog before you upgrade across a major version, and check that your installed plugins list a compatible version.

## Upgrade behavior

### When a new plugin version is published, does Checkstack pick it up?

No. The platform never upgrades plugins on its own. You upgrade by installing the new version over the old one on **Settings > Platform > Plugins**. The preview shows both versions. The new version replaces the old one on every instance while Checkstack runs, and the data is kept. If the new version does not start, the old one keeps running and you see the reason.

### Can I go back to an older version?

Yes, the same way: install the older version. Database changes of the newer version are not undone, so check with the plugin's author that the older version can work with them.

### Does restarting the container upgrade plugins?

On restart, the platform re-loads every `is_uninstallable=true` row in the `plugins` table from the `plugin_artifacts` store. It does **not** re-fetch from npm/GitHub; the tarball in the database is the source of truth. So a restart preserves the exact version you installed, even if upstream has moved on.

### What about core plugins (the built-in ones)?

Core plugins ship inside the Checkstack image. Pulling a newer image upgrades them as a set. There is no per-core-plugin version pinning.

## Uninstall behavior

When you uninstall a runtime plugin from **Settings > Platform > Plugins**, three pieces of state can be touched. The uninstall dialog asks about the ones that hold your data:

| State | What it is | What you choose |
|-------|------------|-----------------|
| Plugin row + tarball | The `plugins` and `plugin_artifacts` rows for the plugin. Always removed on uninstall. | No choice. |
| Plugin Postgres schema | The per-plugin schema (`plugin_<id>`) holding the plugin's tables. Drops everything the plugin ever stored. | **Delete the plugin's database tables** checkbox. **Defaults to off**. |
| Plugin configs | Per-plugin configuration rows in `plugin_configs`. | **Delete the plugin's settings** checkbox. **Defaults to off**. |

The defaults are conservative on purpose: an uninstall is reversible (re-install the same plugin and the configs/data are still there) as long as you don't tick those checkboxes.

> [!CAUTION]
> Ticking **Delete the plugin's database tables** drops the plugin's data tables with `DROP SCHEMA ... CASCADE`. There is no undo. Take a Postgres backup first if you might want the data back.

An uninstall first switches the plugin off and waits up to 60 seconds for every server to unload it. If a server does not finish in time, the uninstall stops with [CSP720](/checkstack/developer-guide/reference/boot-rules/#csp720) before anything is deleted. Uninstall the plugin again once the named server is done.

### Cascading uninstalls

If other installed plugins declare a `@checkstack/<id>` dependency on the plugin you're removing, the uninstall dialog names them. You then choose (the **Also uninstall ...** checkbox, which names them):

- Uninstall without cascade -> the platform refuses (would leave dangling deps).
- Uninstall with cascade -> the platform walks the dependents transitively and uninstalls them too, in dependency order. Each dependent honors the same schema and configuration checkboxes you picked.

### Core plugins cannot be uninstalled

The plugins under **Built-in plugins** have no Uninstall action: they are part of Checkstack and carry its release version. Use the official Docker image to swap the core itself.

## "Plugin loaded on one server but not another"

Every replica compares what it runs with the database every 30 seconds, so one that missed an install or was restarting catches up by itself. If one cannot run the plugin, the Plugins page says "Not running (1 of 3 servers)" with the reason. For the history, check **Settings > Platform > Plugins > Plugin events** (`/settings/plugins/events`) - each lifecycle event is recorded per replica, so you can see exactly which one failed and why.

Most common causes:

- The replica runs another Checkstack version (during a rolling update) that the plugin does not support.
- The replica cannot reach the npm registry to install the plugin's own dependencies.

## Where to go next

- [Install a plugin](/checkstack/user-guide/guides/install-a-plugin/) - the install walkthrough.
- [Plugin distribution](/checkstack/developer-guide/architecture/plugin-distribution/) - the developer-facing distribution rules.
- [Plugin system architecture](/checkstack/developer-guide/architecture/plugin-system/) - lifecycle and multi-instance coordination details.
