---
"create-checkstack-plugin": major
"@checkstack/scripts": major
"@checkstack/dev-server": major
"@checkstack/drizzle-helper": major
"@checkstack/test-utils-frontend": minor
"@checkstack/common": minor
"@checkstack/frontend": patch
"@checkstack/backend": patch
---

Everything the plugin scaffolder produces works the first time: `bun install`, `bun run dev`, `test`, `lint`, `typecheck`, `generate`, `doctor` and `pack`, for the plain plugin and every family. CI proves it with the published packages in an environment that has nothing but Bun and git.

- `bun run dev` runs the whole platform with its pages next to your plugin, so a health check type, a notification channel or a dashboard widget shows up where a user finds it. It needs no database, no encryption key and no `@checkstack/*-backend` of your own.
- An error on save is shown with its file and line, in the terminal and in the browser, and the next save that compiles brings everything back. Requests wait while the backend restarts.
- The scaffold asks for the author, the license and the repository (`--author`, `--license`, `--repository`) and no longer names Checkstack. It starts at version 0.1.0 and keeps its test files out of the package. Unknown options, an invalid scope and the id of a built-in plugin are refused with a clear message, and only Bun is needed (it used to call `npm`).
- The published scaffolder contains `.gitignore` and the test setup again. npm leaves files with these names out of a package.
- `doctor` also finds: Checkstack's author, license or repository on your plugin, the id of a built-in plugin, a second copy of React, zod or another shared package, an update schema that fills in defaults, every procedure that deletes a team-scoped resource without `deletes` (also `remove*`, bulk and global deletes), and contributions the host would refuse. A plugin in `devDependencies` is no finding any more.
- `checkstack-scripts plugin-build` builds the frontend of a plugin. It needs no Node.js, never downloads a package during the build, and does not use the Vite config loader that Vite 9 removes.
- `typeInto` in `@checkstack/test-utils-frontend` fills in a controlled field so React sees it, and test principals and personas accept access rule objects.
- `@checkstack/tracestream-frontend` and `@checkstack/voice-frontend` ship their sources.

This concerns plugin authors only; operators have nothing to do.

BREAKING CHANGES:

- `@checkstack/drizzle-helper` has no `drizzle.config.ts` any more. Use `"generate": "checkstack-migrate-generate"` as the script, as the scaffold does.
- The `build` script of a frontend is `checkstack-scripts plugin-build`. Replace `vite build --configLoader runner` with it.
- The dev server ignores `@checkstack/*-backend` packages your plugin lists to have a host. Remove them.
- `scaffoldStandaloneWorkspace` and the standalone mode of the scaffolding functions take `ownership`.
- Test principals and personas throw on an access rule id that is not qualified by its plugin.
