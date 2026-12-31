---
"@checkstack/scripts": minor
"create-checkstack-plugin": minor
---

Scaffold a plugin of a known kind and fix what every scaffold writes.

- `bun run create <name> --family <id>` and `create-checkstack-plugin <name> --family <id>` start from a working example of a plugin family: `healthcheck-strategy`, `notification-channel`, `auth-strategy`, `integration-provider`, `automation-action`, `storage-backend`, `cache-backend`, `queue-backend`, `secrets-backend`, `speech-engine`, `status-widget`, `dashboard-widget` and `flow-node-type`. Each is modeled on a first-party plugin, registers through the real extension point with the current object-argument APIs, and ships a config schema, an implementation and a `bun:test` test. The plugin id gets the family prefix (`acme` becomes `notification-acme`). The interactive `bun run create` prompt lists the families.
- The families live in ONE registry (`PLUGIN_FAMILIES` in `@checkstack/scripts/scaffold`: id, label, prefix, packages, extension point, host dependencies). The scaffold engine (`scaffoldFamily`), both CLIs, the generated `package.json` and the docs table all read it. `checkstack.family` is scaffolding input only and is never written into a manifest.
- Every scaffolded `package.json` carries `checkstack.apiVersion`, taken from `PLUGIN_API_VERSION` of `@checkstack/common`.
- The `common` and single-package `plugin` templates declare `zod` `^4.2.1` (they declared `^3.23.0`, a range the host never provides). A test keeps every template's `zod` range overlapping `HOST_SHARED_DEPENDENCIES.zod`.
- `checkstack-scripts doctor` classifies a single-package plugin (`checkstack.type: "plugin"`) in its dependency-direction check: importing another plugin's `@acme/widget/backend` or `/frontend` is flagged like a `-backend` / `-frontend` dependency; a host's `-backend-api` and any `/common` stay allowed.
- New guard: every family and both layouts are scaffolded into a throwaway workspace and typechecked with `tsgo`, tested with `bun test`, audited by doctor (zero findings) and checked to import only the public surface of the platform (declared dependencies of published packages, names present in the export snapshot).

The scaffolder's export snapshot gained the family registry and `scaffoldFamily`.
