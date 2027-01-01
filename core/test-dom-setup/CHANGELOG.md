# @checkstack/test-dom-setup

## 1.0.0

### Major Changes

- fe5dedc: Checkstack 1.0.0.

  The platform release (`@checkstack/release`, the Docker tag, About page and
  stamped SDK version) goes from 0.149 to 1.0.0. Every public package takes a
  major bump for the 1.0 release: packages on 0.x
  become 1.0.0, and the few packages already past 1.0 move to their next major.
  From here on the RPC contracts, `*-common` exports, extension points, slots,
  routes, GitOps kinds and the SDK follow semantic versioning and the API
  stability policy (per-plugin contract versions at `/api/<plugin>/v<N>/...` and
  `/rest/<plugin>/v<N>/...`, deprecation before removal, committed API
  snapshots).

  The breaking changes of this release are listed in the individual changesets
  and consolidated in the "Upgrading to 1.0" guide
  (`/checkstack/user-guide/installation/upgrading-to-1-0/`).

  This release fixes three bugs that every 0.x version has. The upgrade repairs
  what they left behind by itself:

  - With the BullMQ queue, failed background work was tried once and then dropped,
    and an event several parts of Checkstack waited for reached only one of them.
  - A secret inside a group of settings could be stored unencrypted and returned
    when the settings were read (the custom CA certificate of an LDAP sign-in, an
    early Vault credential, the backup of integration connections).
  - A plugin that changed its id started with empty tables next to its old data.

  BREAKING CHANGES:

  - Removed packages (no 1.0 release; stop depending on them): `@checkstack/infrastructure-common` and `@checkstack/infrastructure-frontend` are removed. The Queue and cache settings page lives in `@checkstack/queue-frontend` / `@checkstack/cache-frontend` (`/settings/queue-and-cache`); old `/infrastructure/config` URLs redirect.

### Minor Changes

- fe5dedc: Add `renderPlugin` to `@checkstack/test-utils-frontend`: it mounts a frontend plugin's route, extension or any element with the app-shell providers (query client, router, API registry with mocked RPC clients, gate evaluation, `ConfirmProvider`, toasts, text resolver) and renders it as a persona (`adminPersona`, `userPersona`, `teamPersona`, `guestPersona`). `mockApi` supplies typed procedure mocks and `result.calls` records what the page called.

  The DOM test setup moves to the new leaf package `@checkstack/test-dom-setup` so `@checkstack/ui` and `@checkstack/frontend-api` can keep using it without a dependency cycle; `@checkstack/test-utils-frontend/setup` still works.

  The backend, frontend and common scaffold templates each ship one real test that uses the harness.

### Patch Changes

- fe5dedc: A failed assertion on a DOM element prints its markup. It used to print the whole React tree and document, which took seconds per attempt, so a `waitFor` that waits for an element to go away ran into the test timeout.
- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

- fe5dedc: The fields of the automation editor line up again: Group, with its line of help, no longer sits lower than Name and Description. The owning team picker is now a field like every other one, with its help line above the control.
- fe5dedc: A failed assertion on a DOM element, such as `expect(element).toBeNull()`, prints the start of its HTML. It printed the DOM implementation and React's internals before: many megabytes, which could take longer than the test's time limit. A test that waits for an element to go away no longer times out on a busy machine.
