---
"@checkstack/common": minor
"@checkstack/backend": major
"@checkstack/frontend-api": minor
"@checkstack/scripts": minor
---

Plugins declare the Checkstack host versions they support as `checkstack.engines` (a semver range of the platform release, e.g. `"^1.0.0"`).

- The installer refuses a plugin whose range excludes the host, and a third-party plugin that declares none, in the validate step: before the artifact is stored, the `plugins` row is written or anything is migrated. First-party `@checkstack/*` packages ship with the host and may omit it.
- At boot every runtime plugin's range is evaluated before any plugin is imported, registered, sorted or migrated. An incompatible plugin (and a plugin that needs it, and the rest of its bundle) leaves the load set, so none of its migrations run; the host keeps booting, logs the reason, records a failed `in-process-load` event and leaves its frontend remote out. A plugin installed before the field existed and still without it keeps loading.
- `@checkstack/common` exports `enginesRangeSchema`, `hostEnginesRange` and `isFirstPartyPackage`; the `checkstack` block schema gains an optional `engines`.
- Scaffolds (`create`, `create-checkstack-plugin`) emit `engines` as `^<host major>.0.0`, derived from the host version at scaffold time.
- `checkstack-scripts doctor` (and so `plugin-pack`) gains a `compatibility` check (`engines` present, a valid bounded range that includes the host release the `@checkstack/*` dependencies belong to) and a `shared-deps` check (frontend dependencies on the Module Federation singletons match what the host shares; the vite config builds through `defineFederationRemote`).
- `@checkstack/frontend-api` splits the shared-singleton declaration into `@checkstack/frontend-api/federation-shared` (re-exported by `/federation`) so tooling can read it without loading Vite.

BREAKING CHANGES:
- Installing a third-party plugin package without `checkstack.engines` is refused. Add `"checkstack": { "engines": "^<host major>.0.0" }` and re-pack.
