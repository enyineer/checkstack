---
title: "Developing Plugins in Isolation"
description: "Develop a Checkstack plugin from its own repo. No monorepo checkout. No upload loop. No Docker bind-mount tricks."
---

Develop a Checkstack plugin from its own repo. No monorepo checkout. No
upload loop. No Docker bind-mount tricks.

This page is the reference: scaffolder options, layouts, the dev server, its
flags, databases and personas. To follow one path from scaffold to published
plugin, read [Write your first plugin](/checkstack/developer-guide/getting-started/first-plugin/).

```bash
bunx @checkstack/dev-server@latest
```

`@checkstack/dev-server` is the published npm package that ships the
dev server; it exposes a `checkstack-dev` binary so once you've added
it as a devDependency, your `package.json` can wire `"dev":
"checkstack-dev"` and you run `bun run dev` from then on (see the
bootstrap section below). The `bunx @checkstack/dev-server@latest` form
is for a one-shot try before any install - pin `@latest` so Bun does not
run a stale cached copy (see [Keep the tooling current](#keep-the-tooling-current)).

The command boots the same backend code path Checkstack uses
in production, with two well-defined dev overrides:

- **Filesystem plugin discovery is skipped.** Only your plugin loads - 
  nothing else from a `core/` or `plugins/` directory.
- **Auth is a dev persona, not a login.** By default the dev server runs
  as `admin`: every access rule the platform registers is granted to a
  `dev-user` identity. Run `checkstack-dev --as editor` (or `viewer`,
  `guest`) to see your plugin as a user who is not all-powerful. See
  [Test as another user](#test-as-another-user-personas).

Your plugin's `register()` runs against a real `PluginManager`, real
`coreServices.*`, real oRPC routing, real Drizzle migrations. The boot
code is the *exact* same module that ships in the production Docker image
 - there is no parallel "dev backend" stack to drift from.

When you save a file under `./src`, the backend restarts. Bun cold-starts
in well under a second for a single plugin, so the loop stays tight.

## Prerequisites

1. **Bun installed locally** (`curl -fsSL https://bun.sh/install | bash`).
2. **Nothing else for the database.** With no `--db-url` and no
   `DATABASE_URL`, the dev server starts an embedded Postgres 16 with its
   data in `./.checkstack/dev-db` (it prints the path, and git-ignores the
   folder). See [Which database it uses](#which-database-it-uses). If you
   prefer a container, the smallest setup is:

   ```bash
   docker run --name checkstack-dev-pg -d -p 5432:5432 \
     -e POSTGRES_USER=checkstack \
     -e POSTGRES_PASSWORD=checkstack \
     -e POSTGRES_DB=checkstack \
     postgres:16-alpine
   ```

   Then point the dev server at it with `--db-url` or `DATABASE_URL`
   (`postgresql://checkstack:checkstack@localhost:5432/checkstack`).

3. **A valid plugin `package.json`.** The dev server validates the same
   `installPackageMetadataSchema` the runtime install pipeline uses, so
   missing or malformed fields fail fast before anything boots. See
   [Plugin Distribution & Packing](/checkstack/developer-guide/architecture/plugin-distribution/#anatomy-of-an-installable-plugin)
   for required fields.

## Bootstrap a new plugin repo

Working inside the Checkstack monorepo instead? Run
`bun run create <name> --kind full --location plugins --yes` to scaffold the
three-package form into `plugins/`, or add `--single` for one package. This
section covers the standalone bootstrapper.

Use `create-checkstack-plugin` to scaffold a complete standalone workspace in
one command:

```bash
bunx create-checkstack-plugin@latest widget --scope acme --yes
```

Always pin `@latest`. Bun caches the package per `name@version` and may serve a
stale copy otherwise - see [Keep the tooling current](#keep-the-tooling-current).

| Option | Effect |
|--------|--------|
| `<dir>` (positional) | The directory (and plugin name) to create. Prompted for when omitted. |
| `--scope <name>` / `--no-scope` | The npm scope (`acme` for `@acme/widget`), or none. Prompted for when omitted. |
| `--family <id>` | Start from a plugin family: a working example that contributes to a host extension point (`healthcheck-strategy`, `notification-channel`, `storage-backend`, ...). See [Start from a plugin family](/checkstack/developer-guide/getting-started/plugin-families/). Excludes `--packages` and `--with-backend-api`. |
| `--packages` | Scaffold three packages instead of one. |
| `--with-backend-api` | Also scaffold `<name>-backend-api`, the contract other plugins' backends depend on instead of `<name>-backend`. Implies `--packages`. |
| `--no-git` | Skip `git init`. |
| `--yes`, `-y` | Accept defaults without prompting. |
| `--registry <url>` | Resolve `@checkstack/*` versions from another registry (env `CHECKSTACK_SCAFFOLD_REGISTRY`). |
| `--version-tag <tag>` | The dist-tag to resolve (default `latest`). |

The scaffolder resolves the concrete published `@checkstack/*` versions from
the registry at scaffold time (each package independently - they are 0.x and
not lockstepped) and writes them as caret ranges in the generated
`package.json` files. It then runs `git init` in the new directory.

### Layouts

**One package (the default).** A single plugin package with a `common`
contract part, a `backend` implementing it and a `frontend` consuming it,
exposed as the `./common`, `./backend` and `./frontend` entry points of the
package `exports`:

```text
widget/
  package.json               # root workspace: dev, pack, doctor, compat, typecheck, lint, test
  packages/widget/
    package.json             # checkstack.type "plugin"; exports ./common ./backend ./frontend
    src/common/              # contract, schemas, access rules, plugin metadata, routes
    src/backend/             # router, service, Drizzle schema, tests
    src/frontend/            # list page, plugin entry, tests
    e2e/                     # Playwright persona test
    drizzle/                 # migrations (bun run generate adds the next one)
```

`bun run dev` boots the plugin with hot reload for the backend and the
frontend, and `bun run pack` writes ONE tarball you upload in the Plugin
Manager or publish to npm. Prefer this form unless the parts need separate
versions or separate publishing; see
[Single-package plugins](/checkstack/developer-guide/architecture/plugin-distribution/#single-package-plugins).

**Three packages (`--packages`).** `widget-common`, `widget-backend` and
`widget-frontend` under `packages/`, tied together by `checkstack.bundle`. The
core plugins use this form. See
[Multi-package plugins](/checkstack/developer-guide/architecture/plugin-distribution/#multi-package-plugins-bundles).

The generated root `eslint.config.mjs` also applies `checkstack.configs.recommended`
from `@checkstack/eslint-plugin` (a root dev dependency) to the frontend part
(`src/frontend`, or the frontend package in the three-package form),
so `bun run lint` flags Tailwind classes that break the Porcelain look. See
[Plugin templates](/checkstack/developer-guide/examples/plugin-templates/#generated-lint-config).

## Keep the tooling current

`create-checkstack-plugin`, `@checkstack/dev-server`, and `@checkstack/scripts`
are published to npm and run through Bun's cache. Understanding how that cache
behaves saves you from a confusing "I published a fix but the old behavior is
still running" loop.

- **Resolving the latest version.** A bare `bunx create-checkstack-plugin`
  resolves the `latest` dist-tag from npm on each run - it is *not* pinned to
  the first version you happened to cache. But Bun's view of "what is latest" is
  driven by a cached registry manifest, and Bun deliberately ignores the
  `Age` header, so it "may be about 5 minutes out of date to receive the latest
  package version metadata from npm". Right after a publish, expect up to a
  ~5-minute window before a fresh resolve sees it.
- **Package contents are cached by version.** Downloaded tarballs live at
  `~/.bun/install/cache/<name>@<version>` and are content-addressed by version
  with no time-based expiry. A new version is a new cache key (so you get it
  automatically), but **re-publishing the *same* version with different
  contents is never re-fetched** - always bump the version.
- **Pin `@latest` in example/one-off commands.** Writing
  `bunx create-checkstack-plugin@latest` (rather than the bare name) makes the
  intent explicit and forces resolution of the `latest` dist-tag.

To force a refresh immediately - e.g. you just published and do not want to wait
out the manifest window, or you need to bust a same-version tarball:

```bash
bun pm cache rm          # clear Bun's global install cache, then re-run
# or, more surgically, target a single package:
rm -rf ~/.bun/install/cache/create-checkstack-plugin@*
```

> [!NOTE]
> A scaffolded plugin's own `package.json` scripts call the **installed binaries**
> (`"pack": "checkstack-scripts plugin-pack"`, `"dev": "checkstack-dev"`), not
> `bunx`. Those resolve from `node_modules/.bin` against the pinned
> `@checkstack/scripts` / `@checkstack/dev-server` devDependencies, so a committed
> script always runs the version your lockfile installed - never a cache-resolved
> "latest". Use `@latest` only for the one-shot `bunx` commands above.

Then boot it:

```bash
cd widget
bun install
bun run dev
# backend: http://localhost:3000
# frontend: http://localhost:5173
```

The backend serves the example `listItems` / `createItem` / ... procedures
immediately - a `drizzle/0000_init` migration runs automatically on boot to
create the `items` table. No Redis, no queue, no extra config. Open
`http://localhost:5173` to see the frontend list page, and follow
[Write your first plugin](/checkstack/developer-guide/getting-started/first-plugin/)
to change it.

> [!NOTE]
> **Frontend HMR works from a published install.** The Vite dev server
> resolves `@checkstack/frontend` (which ships as a dependency of
> `@checkstack/dev-server`) and the Vite React plugin from the dev server's
> own install location, so a plugin scaffolded and `bun install`ed from the
> registry gets HMR without depending on `@checkstack/frontend` directly. A
> `-frontend` sibling that lives in your workspace (the standalone scaffold
> layout) is picked up by scanning sibling package directories, so it does
> not need to be an installed dependency either. The one prerequisite is the
> obvious one: run `bun install` so your plugin's dev dependencies (including
> `@checkstack/dev-server`) are present before `bun run dev`.

> [!TIP]
> **Tailwind styling works in dev from a published install.** Your own
> custom Tailwind utility classes are compiled into the dev CSS, not just
> the built-in `@checkstack/ui` components. `@checkstack/frontend` ships the
> Tailwind toolchain (`tailwindcss`, `autoprefixer`, `tailwindcss-animate`)
> as runtime dependencies and exports a shared theme preset at
> `@checkstack/frontend/tailwind-preset`. The dev server applies that preset
> and injects your plugin's own source globs (`<plugin>/src/**`) into
> Tailwind's `content`, so classes you write in your `-frontend` components
> render live with HMR. If you want to reuse the platform theme in your own
> Tailwind config, add the preset:
>
> ```js
> // tailwind.config.js
> import checkstackPreset from "@checkstack/frontend/tailwind-preset";
>
> export default {
>   presets: [checkstackPreset],
>   content: ["./src/**/*.{ts,tsx}"],
> };
> ```

Open the URL. The plugins page (**Settings > Platform > Plugins**) shows your plugin loaded; any
procedures it exposes are reachable at `/api/<pluginId>/*`.

## Core plugin dependencies are co-loaded

Real plugins almost always depend on platform plugins - 
`@checkstack/healthcheck-backend` for a health check strategy,
`@checkstack/notification-backend` for a notification strategy,
`@checkstack/catalog-backend` for a custom catalog kind, etc. The dev
command walks your plugin's `package.json#dependencies` (recursively)
and loads every `@checkstack/*-backend` package it finds alongside the
plugin under dev. Without this, your plugin's `init()` would hit
unregistered services and the boot would deadlock.

Two cases the resolver handles automatically:

- **Transitive backend deps.** If your plugin depends on
  `@checkstack/notification-discord-backend`, which itself depends on
  `@checkstack/notification-backend`, both load.
- **Auto-included dev providers.** When no queue or cache provider is
  in your dep graph (the common case for non-`queue-*` /
  non-`cache-*` plugins), the dev command auto-includes
  `@checkstack/queue-memory-backend` and
  `@checkstack/cache-memory-backend` so the platform's queue and cache
  services have a registered strategy. They're zero-config and fine
  for dev. Operators wire BullMQ / Redis / etc. in production.

You'll see a line like the following in the boot log:

```text
📦 Co-loading 3 core plugin deps:
   @checkstack/healthcheck-backend, @checkstack/queue-memory-backend, @checkstack/cache-memory-backend
```

Frontend (`-frontend`) and tooling-type packages are not co-loaded as
backend plugins - they're resolved through their own paths (the Vite
dev server for frontend, transitive type imports for common).

## Frontend plugins

When `package.json#checkstack.type === "frontend"` (or your `-backend`
declares a `-frontend` sibling in `checkstack.bundle`), the dev command
also spawns a Vite dev server with HMR on
[http://localhost:5173](http://localhost:5173). The Vite server proxies
`/api` and `/assets/plugins` to the backend on :3000, so the SPA can
talk to the plugin you just registered.

Behind the scenes, Vite serves `core/frontend`'s `dev-main.tsx` shell - 
the same `App.tsx`, `loadPlugins()`, `ThemeProvider`, etc. that ship in
production. Your plugin module is mounted via the
`virtual:checkstack-dev-plugin` alias resolved at config time. Saving a
component in your plugin triggers React Fast Refresh in the browser - 
no full reload.

For pure backend plugins, the Vite server is skipped; only port 3000
runs.

To keep a frontend plugin in line with the Checkstack visual language, add
the published style rules to your `eslint.config.js`. They flag gradients,
resting shadows, blurs, raw palette colors and the other effects the app does
not use, and name the design token to use instead (see
[UI guards](/checkstack/developer-guide/frontend/ui-guards/)):

```js
import checkstack from "@checkstack/eslint-plugin";

export default [
  // ...your existing config
  checkstack.configs.recommended,
];
```

> [!NOTE]
> `@checkstack/ui`'s Monaco `CodeEditor` works in standalone `bun run dev`.
> Because `@checkstack/ui` is a pre-bundled npm dependency in a standalone
> install, Vite can't process the Monaco language workers it imports via
> `?worker&url` during dependency pre-bundling. The dev server therefore
> pre-builds those workers once (cached under
> `node_modules/.cache/checkstack-dev-monaco`) and serves them, so the editor
> renders the same as in the monorepo. The first `bun run dev` after installing
> or upgrading the editor packages takes a little longer while the workers
> build; subsequent runs reuse the cache.

## What `bun run dev` does

```mermaid
sequenceDiagram
    participant Dev as Plugin author
    participant DevServer as @checkstack/dev-server
    participant Backend as @checkstack/backend
    participant Watcher as fs.watch on ./src

    Dev->>DevServer: bun run dev (checkstack-dev)
    DevServer->>DevServer: validate package.json
    DevServer->>DevServer: resolve @checkstack/backend
    DevServer->>Backend: spawn `bun run <backend-entry>`<br/>env: CHECKSTACK_DEV_PLUGIN_PATH=cwd<br/>env: CHECKSTACK_DEV_AUTH=true
    Backend->>Backend: skipDiscovery=true; load plugin manually
    Backend->>Backend: register dev auth (persona: admin grants every rule)
    Backend->>Dev: HTTP 200 on http://localhost:3000
    Watcher-->>DevServer: file change in ./src
    DevServer->>Backend: SIGTERM
    DevServer->>Backend: respawn
```

Two env vars do the work. Both are inert in production - `core/backend`
refuses `CHECKSTACK_DEV_AUTH=true` when `NODE_ENV=production` and ignores
`CHECKSTACK_DEV_PLUGIN_PATH` if unset.

## Command-line flags

```text
bunx @checkstack/dev-server@latest --help
```

(After installing `@checkstack/dev-server` as a devDependency, the
binary is on the local `node_modules/.bin` path, so `bun run dev --
--help` or `checkstack-dev --help` both work too.)

| Flag                   | Default                                                                  | Notes                                              |
|------------------------|--------------------------------------------------------------------------|----------------------------------------------------|
| `--cwd <dir>`          | `process.cwd()`                                                          | Plugin directory.                                   |
| `--port <num>`         | `3000` (or `$PORT`)                                                      | Backend HTTP port.                                  |
| `--frontend-port <num>`| `5173` (or `$FRONTEND_PORT`)                                             | Vite dev port. Only used when the plugin (or a bundle sibling) is a `-frontend`. |
| `--as <persona>`       | `admin` (or `$CHECKSTACK_DEV_PERSONA`)                                   | Who the instance runs as: `admin`, `editor`, `viewer` or `guest`. |
| `--db-url <url>`       | `$DATABASE_URL`                                                          | Postgres URL for core + plugin migrations. If it is set and unreachable the dev server exits with an error. |
| `--embedded-db`        | off                                                                      | Always use the embedded Postgres. Conflicts with `--db-url` / `DATABASE_URL`. |
| `--db-dir <dir>`       | `./.checkstack/dev-db`                                                   | Where the embedded Postgres keeps its data.         |
| `--no-watch`           | watching enabled                                                         | Disable auto-restart on file changes.               |

## Which database it uses

The dev server picks the database like this and prints the choice at
startup:

1. **Configured** (`--db-url` or `DATABASE_URL`): used as given. If nothing
   answers there, the dev server exits with an error. It never swaps a
   configured database for another one, because you asked for that data.
2. **Embedded**: nothing configured. A real Postgres 16
   (the same major version as the production image) starts inside the dev
   server, bound to `127.0.0.1` on a free port, with its data in
   `./.checkstack/dev-db`. The folder carries its own `.gitignore`. The data
   survives restarts; delete the folder to start fresh.

The dev server never uses a Postgres just because one answers on
`localhost:5432`: that may be your main Checkstack dev database or another
project's, and the dev server runs migrations and seeds personas into the
database it uses. To use a local Postgres, configure it.

```text
$ bun run dev
🗄 Database: embedded Postgres (no --db-url or DATABASE_URL configured), data in /work/widget/.checkstack/dev-db
👤 Persona: admin (every access rule (the default))
```

Force the embedded database with `checkstack-dev --embedded-db` (for example
to keep a throwaway dataset next to a Postgres you use for other work).

The dev server also loads the platform's auth plugin and runs the
migrations of every platform plugin it co-loads, so a fresh database has all
the tables your plugin's dependencies need.

## Test as another user (personas)

The admin default grants every access rule, which hides a whole class of bugs:
a page that is invisible to a team member, an action a read-only user can
still click, a picker that offers resources the backend then rejects. Run
the dev server as a persona to see what a real user sees:

```bash
checkstack-dev --as editor
```

| Persona  | Who it is                                                                 |
|----------|---------------------------------------------------------------------------|
| `admin`  | The default. A synthetic `dev-user` with every access rule.               |
| `editor` | A real seeded user with the viewer role, in the `Dev team`, which holds a team grant to create and edit every team-scoped resource type your plugin registers. No global manage rule. |
| `viewer` | A real seeded user with the viewer role (read-only global rules) and no team. |
| `guest`  | Anonymous and signed out, with the anonymous role's rules.                |

The personas are not a shortcut. `editor` and `viewer` are ordinary rows in
the auth plugin's tables (user, role, team membership and, for the editor, a
`creator` relation tuple per team-scoped type), and every request is
authorized by the same code as in production: the role and capability
resolution, the access-rule check in the RPC middleware, the relation-tuple
engine for team grants, and the frontend gate facts (`getMyAccessRules`,
`myManageableTypes`). `guest` is the real anonymous caller. If a procedure
works for `editor` here, it works for a team-scoped user in production.

The rows are seeded idempotently on every boot and only when dev auth is
on. A role you change on a persona in the Teams or Roles UI survives a
restart.

With a frontend running, a **Dev persona** badge in the bottom-left corner of
the page shows the current persona and switches it without a restart (it
sets a `checkstack_dev_persona` cookie that the dev backend reads on every
request). Backend-only plugins can set the same cookie by hand:

```bash
# As the viewer persona: reading works, a manage procedure is refused (403).
curl -X POST http://localhost:3000/api/widget/createWidget \
  -H 'content-type: application/json' \
  -H 'cookie: checkstack_dev_persona=viewer' \
  -d '{"json": {"name": "demo"}}'
```

> [!NOTE]
> The persona only decides who the request runs as. Whether the page or
> procedure is allowed is still declared where it always is: the route's
> `gate`, the contract's `access` rules and `instanceAccess` mode. See the
> RLAC rules in the contributor guide for how to choose them.

## Hitting your plugin

By default auth is the `admin` persona, so any browser tab or curl invocation
against `http://localhost:3000/api/<pluginId>/...` authorizes as the dev user
with full access (use `--as` or the cookie above for anyone else). To test
from curl:

```bash
curl -X POST http://localhost:3000/api/widget/listWidgets \
  -H 'content-type: application/json' \
  -d '{"json": {}}'
```

oRPC's `RPCHandler` accepts JSON envelopes; the
[`@orpc/client`](https://orpc.unnoq.com/) packages produce them
automatically if you wire a typed client.

## Logs

The dev server pipes the backend's `stdout` / `stderr` to your terminal
via `stdio: "inherit"`. You see exactly what production logs would show
 - Winston-formatted lines including request/response logs, plugin
lifecycle events, and any RPC error stack traces.

## Database state

Migrations run against the dev database on every boot. The `plugins`
table tracks your plugin (the dev server also passes through the install
event recorder), so you can open the plugin events page (`/settings/plugins/events`) to see
register/init traces.

To wipe state and start fresh with the embedded database, stop the dev
server and delete `./.checkstack/dev-db`. With a Docker Postgres, drop and
recreate the database:

```bash
docker exec -it checkstack-dev-pg \
  psql -U checkstack -c "DROP DATABASE checkstack;"
docker exec -it checkstack-dev-pg \
  psql -U checkstack -d postgres -c "CREATE DATABASE checkstack;"
```

## Validation against production

Before tagging a release, validate that the runtime install path - 
metadata schema, compatibility check, install scripts handling - is
happy with what you've built:

```bash
bun run doctor
bun run compat
bun run pack
```

`doctor` audits the plugin, `compat` checks that every `@checkstack/*` name you
import still exists in the installed host packages, and `pack` runs doctor,
typecheck and lint before it writes the tarball. See
[Plugin doctor](/checkstack/developer-guide/tooling/plugin-doctor/) and
[Plugin distribution](/checkstack/developer-guide/architecture/plugin-distribution/).

For a final smoke test, pack and install via the plugins page of a
real Checkstack deployment (or the same dev server's UI). The dev server
loads your plugin via `manualPlugins`; the install path loads it from a
tarball. They exercise the same `register()` / `init()` hooks but not
the same install code path, so the pack-and-install run is a useful
final check.

## Troubleshooting

An error with a code such as `[CSP202]` is explained on [Boot rules and errors](/checkstack/developer-guide/reference/boot-rules/). The dev server applies the same rules as an instance that installs your plugin.

**`Could not locate @checkstack/backend`**

Make sure `@checkstack/dev-server` is in your devDependencies, and that
the platform package matching your plugin's type is too - `@checkstack/backend`
for a backend plugin, `@checkstack/frontend` for a frontend plugin (or
both for a multi-package plugin that ships frontend + backend together).
The dev server resolves them from your plugin's own `node_modules` (so
the version your plugin pins is what runs). Run `bun install` again.

**Port 3000 in use**

Pass `--port 4000` or set `PORT=4000` in your environment.

**Postgres connection refused**

The Postgres you configured with `--db-url` or `DATABASE_URL` is not
reachable. Start it (for example the Docker container above), fix the URL,
or unset both to use the embedded Postgres.

**`Plugin package.json failed install-time validation`**

Add the missing field. The error lists the exact path
(`checkstack.type`, `description`, etc.). The validator is the same
Zod schema the runtime install uses - see the
[required fields table](/checkstack/developer-guide/architecture/plugin-distribution/#required-packagejson-fields).

**Restart loop on every save with no actual change**

Editor temp files (Vim swap files, IDE autosave artifacts) can trigger
spurious events. The dev server already filters dotfiles and `~`-suffixed
files. If your editor uses a different pattern, file an issue with the
filename so we can extend the filter.

## Fallback: workspace fork

For deep core debugging - stepping through `core/backend` while a plugin
runs - checking out the upstream Checkstack repo and dropping your
plugin into `plugins/` still works as it always did:

```bash
git clone https://github.com/enyineer/checkstack
cd checkstack
git -C plugins/ clone <your-plugin-repo>
bun install
bun run typecheck:references:generate
bun run dev
```

Use this when the dev server isn't enough - almost always when you're
contributing a core change *alongside* a plugin change.

## See also

- [Write your first plugin](/checkstack/developer-guide/getting-started/first-plugin/) - the
  tutorial from scaffold to published
- [How to contribute X](/checkstack/developer-guide/reference/how-to-contribute/) - which
  extension point to use for what
- [Plugin Distribution & Packing](/checkstack/developer-guide/architecture/plugin-distribution/) - 
  how to ship your plugin once it's working
- [Backend Plugin Development](/checkstack/developer-guide/backend/plugins/) - writing the
  plugin's code itself
- [Frontend Plugin Development](/checkstack/developer-guide/frontend/plugins/)
- [Common Plugin Guidelines](/checkstack/developer-guide/common/plugins/)
