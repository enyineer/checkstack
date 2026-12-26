---
"@checkstack/backend": minor
"@checkstack/backend-api": minor
"@checkstack/scripts": patch
---

Keep the development backend's plugin and package caches outside the checkout, so installing or uninstalling a runtime plugin no longer stalls the Vite dev server.

- New `CHECKSTACK_RUNTIME_PLUGINS_DIR` setting chooses where runtime plugins are unpacked. The default is unchanged (`runtime_plugins/` under the backend's working directory).
- `bun run dev` now starts the backend through `src/dev.ts`, which points `CHECKSTACK_RUNTIME_PLUGINS_DIR` and `CHECKSTACK_DATA_DIR` at `~/.cache/checkstack/dev/<checkout>/<namespace>/` (or `XDG_CACHE_HOME`) unless they are set. Both folders are caches rebuilt from the database on boot, so nothing is lost; the old `core/backend/runtime_plugins` and `core/backend/.data` folders in a checkout can be deleted.
- `devStatePaths` / `devStateEnvDefaults` in `@checkstack/backend-api/dev-state` compute those folders.
- The PR preview uses its own namespace folder for both, and seeds its script-package store from the dev instance's actual store (it looked in `<repo>/.data`, where the dev backend never wrote). `--wipe` removes the preview's folder.
