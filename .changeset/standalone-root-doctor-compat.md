---
"@checkstack/scripts": patch
---

The scaffolded standalone workspace root declares `@checkstack/scripts` and runs `bun run doctor` / `bun run compat`; its CI workflow uses them. `bunx checkstack-scripts` looked the name up in the registry instead of the installed bin, so the scaffolded CI could not run either check.

`checkstack-scripts compat` resolves each installed `@checkstack/*` package from the importing package's directory, as TypeScript and Bun do, so it finds the host's export snapshots in an isolated install (each workspace package links its own `node_modules`); it searched only from the workspace root before.
