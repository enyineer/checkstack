---
title: "Frontend plugin federation"
description: "Build a frontend plugin as a Module Federation remote with defineFederationRemote and understand how shared dependencies are resolved."
---

A frontend plugin ships as a Module Federation remote that the host loads at runtime. `defineFederationRemote()` from `@checkstack/frontend-api/federation` returns the complete Vite config for it, so a plugin's `vite.config.ts` is one line.

## Define a remote

```ts
// vite.config.ts
import { defineFederationRemote } from "@checkstack/frontend-api/federation";

export default defineFederationRemote();
```

The helper wires the React plugin, the federation plugin, the asset base path (`/assets/plugins/<package>/@<version>/`, from the package's `name` and `version`), the remote name derived from the package name and the shared dependency set. Options:

| Option      | Default           | Notes                                                                           |
|-------------|-------------------|---------------------------------------------------------------------------------|
| `root`      | `process.cwd()`   | Package directory                                                               |
| `entry`     | `./src/index.tsx` | The module exposed to the host                                                  |
| `sharedSet` | `"full"`          | `"lean"` shares only `react` and `@checkstack/frontend-api` (public renderers)  |

Build with `plugin-build`. It runs the `vite` of your package under Bun, so it also works on a machine without Node.js, and passes further flags on to `vite build`:

```json
{ "scripts": { "build": "checkstack-scripts plugin-build" } }
```

## Shared dependencies

The shared list lives in one place, `FEDERATION_SHARED` in `@checkstack/frontend-api`. The host (`defineFederationHost`) and every remote read it: `react`, `react-dom`, `react-router`, `@tanstack/react-query` and `@checkstack/frontend-api`, all singletons. Do not hand-write a `shared` block in a plugin.

## Version mismatch log

When a remote is registered, the host compares the shared versions the remote was built against (from its `mf-manifest.json`) with what the host provides. On a mismatch it logs a warning naming the plugin, its package, the dependency and both versions:

```text
Plugin "widget" (package @acme/widget-frontend) requires shared dependency react-router@^7.1.0 but the host provides 8.5.3, built against 7.1.5. Rebuild the plugin against this host version.
```

The check is diagnostic only and never blocks loading. Rebuild the plugin against the host's versions to clear it.
