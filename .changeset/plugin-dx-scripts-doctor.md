---
"@checkstack/scripts": minor
---

Add `checkstack-scripts doctor`, which audits a plugin package (manifest, plugin id, AI exposure, API docs, input bounds, IA placement, manage capabilities, config bounds) and exits non-zero on findings, with `--json`. `plugin-pack` now runs doctor first and refuses to pack on findings, typechecks and lints every package of a bundle (`--skip-checks` skips both), and writes `checkstack.pluginId` from the code into the packed manifest. Scaffolded plugins no longer carry `checkstack.pluginId`, declare a metadata `title`, build with `vite build --configLoader runner`, and use `defineFederationRemote()`.
