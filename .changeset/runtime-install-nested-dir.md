---
"@checkstack/backend": patch
---

Installing a single-package plugin at runtime (npm, GitHub release or tarball) now works when the runtime plugins directory sits below another `package.json`, as it does in the Docker image (`/app/runtime_plugins` below `/app`) and in the monorepo. The install used to run `bun install` in place, which put the package into the parent project instead, so the plugin never loaded. It now uses the same throwaway-root install as bundles.
