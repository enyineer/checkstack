---
"@checkstack/backend": major
"@checkstack/backend-api": major
"@checkstack/frontend": minor
"@checkstack/pluginmanager-common": minor
"@checkstack/pluginmanager-frontend": minor
"@checkstack/test-utils-backend": major
"@checkstack/e2e": patch
---

Installed plugins can be upgraded and downgraded in place, and a broken one never stops the platform.

What operators notice, with nothing to do:

- Installing a newer or older version over an installed plugin replaces it on every instance without a restart. The preview says "Upgrade ... from 1.0.0 to 1.1.0", the data is kept, and the old version keeps running when the new one does not start.
- Events and jobs that arrive while a plugin is being replaced wait for the new version. An uninstall discards them and cancels the plugin's schedules. A version that renames the plugin takes the data along, and gives it back when it does not start.
- An id an installed plugin had before stays reserved while that plugin is installed, so nobody else can take over data an administrator still has to decide about.
- The Plugins page shows per plugin whether it runs on every instance, why not, and a link to the explanation. A success message appears only when the plugin really runs. The API says the same: `pluginmanager.install` answers `success: true` only when every running instance runs the new version, with `change`, `version`, `previousVersion`, `instances` and `pendingInstances` as the details.
- A plugin that cannot be restored, loaded, migrated or initialized is left out together with the plugins that need it. Before, some of these kept Checkstack from starting.
- A plugin can no longer take the id of a built-in or another installed plugin, and an uninstall never drops a schema that belongs to somebody else. When a release brings a built-in plugin with the id of an installed one, the installed plugin's tables are moved to a schema of their own, nothing is deleted, and the Plugins page says what to do.
- A plugin made of several packages is restored correctly after a container restart, and uploading a package again no longer damages the installed one.

BREAKING CHANGES:
- `registerCleanup` and the `pluginDeregistering` hook receive a third `reason`, `"upgrade"`: another version of the plugin takes over. Stop what runs in the process and keep shared data.
- `env.registerRouter` is removed. Use `rpc.registerRouter`. A second router for one API version is an error.
- `os` and `baseContractBuilder` are no longer exported from `@checkstack/backend-api`. Build routers with `implementContract`; the host refuses any other router, because its procedures would run without authorization.
- `registerExtensionPoint` must be called from `register()`.
- A plugin whose contract team-scopes a resource it never registers with `env.registerResource` no longer starts.
- `createTestPlugin` runs the same checks as the host, so a plugin that would not start fails its test.
