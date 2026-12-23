---
title: "Developing plugins in isolation"
description: "The scaffolder, the dev server that runs the whole platform next to your plugin, its flags, databases and personas."
---

Develop a Checkstack plugin in a repository of its own: no monorepo checkout, no
upload loop, no Docker.

This page is the reference: scaffolder options, layouts, the dev server, its
flags, databases and personas. To follow one path from scaffold to published
plugin, read [Write your first plugin](/checkstack/developer-guide/getting-started/first-plugin/).

`bun run dev` in a scaffolded plugin starts `checkstack-dev` from the
`@checkstack/dev-server` package. It runs the whole platform next to your plugin,
so you see your work where a user would: your health check type in the health
check editor, your widget on a dashboard, your page in the sidebar. The backend
is the module the production image runs, and three things differ from
production:

- **Your plugin comes from your folder.** It loads from `src/` instead of an
  installed package, and is held to the same rules as an installed one.
- **Auth is a dev persona, not a login.** You are an administrator until you
  choose otherwise. See [Test as another user](#test-as-another-user-personas).
- **The database can be embedded.** See [Which database it uses](#which-database-it-uses).

When you save a file, the frontend updates in place and the backend restarts. A
syntax error is printed with its file and line and shown in the browser; the next
save that compiles brings everything back.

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
| `--author <name>` | The `author` of your packages. Default: your name in `git config`. |
| `--license <id>` | The `license` of your packages, an SPDX id. Default: `UNLICENSED` (nobody else may use it) until you choose. |
| `--repository <url>` | The `repository` of your packages. Left out when omitted. |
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

The author, the license and the repository are yours. The install dialog shows
them to the operator who decides whether to trust the plugin, so set them before
you publish; `bun run doctor` tells you when something is missing.

The plugin id is the name you chose, and it cannot be the id of a built-in plugin
(`healthcheck`, `catalog`, ...): yours would answer in its place. The scaffolder
and `doctor` refuse those.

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

Then start it:

```bash
cd widget
bun install
bun run dev
```

Open `http://localhost:5173`. The first start creates the database and takes about
ten seconds longer than the next ones. Your plugin's migrations run at every
start.

## What runs next to your plugin

The dev server loads the core platform with its pages (catalog, health checks,
incidents, automations, notifications, dashboards, status pages, settings and the
rest), the in-memory queue and cache, local file storage and the encrypted secret
store. You install and configure none of it.

A plugin that builds on others depends on their CONTRACT packages only:
`@checkstack/healthcheck-backend-api` for a health check type,
`@checkstack/notification-backend-api` for a notification channel. It never
depends on the host's `*-backend`; `bun run doctor` refuses that, because the
backend comes with the instance. The dev server finds the plugin behind each
contract package in your `dependencies` and loads it, its frontend included. That
works for contract packages of other vendors too: add the plugin that offers the
extension point to your `devDependencies`, so it is installed on your machine.

```json
{
  "dependencies": { "@other/paging-backend-api": "^1.0.0" },
  "devDependencies": { "@other/paging-backend": "^1.0.0" }
}
```

A contract package whose plugin is not installed is named at the start, with the
package to add.

## The frontend

Vite serves the same app shell as production on
[http://localhost:5173](http://localhost:5173) and forwards `/api` and
`/assets/plugins` to the backend. Your components update in place when you save.
Tailwind classes you write in your plugin are compiled as you use them, and the
code editor of `@checkstack/ui` works; the first start after an install builds its
workers once.

The generated `eslint.config.mjs` holds the visual rules of
[UI guards](/checkstack/developer-guide/frontend/ui-guards/). In a repository you
set up by hand, add them yourself:

```js
import checkstack from "@checkstack/eslint-plugin";

export default [
  // ...your existing config
  checkstack.configs.recommended,
];
```

## What `bun run dev` does

```mermaid
sequenceDiagram
    participant Dev as You
    participant DevServer as checkstack-dev
    participant Vite as App (5173)
    participant Backend as Backend (3000)

    Dev->>DevServer: bun run dev
    DevServer->>DevServer: check package.json, find the plugins it builds on
    DevServer->>DevServer: start the embedded Postgres
    DevServer->>Backend: start the platform with your plugin
    DevServer->>Vite: start the app
    DevServer->>Dev: Ready: http://localhost:5173
    Dev->>DevServer: save a backend file
    DevServer->>Backend: restart
    Note over Vite,Backend: requests wait until the backend answers
```

While the backend restarts, requests wait for it instead of failing. When it
cannot start, the page shows why and reloads by itself once it can.

The dev plugin and the dev persona work outside production only: the backend
refuses to start with them when `NODE_ENV=production`.

## Command-line flags

Pass flags from the plugin's package (the workspace root forwards none):

```bash
cd packages/widget
bun run dev -- --as viewer --port 4000
```

| Flag                   | Default                                                                  | Notes                                              |
|------------------------|--------------------------------------------------------------------------|----------------------------------------------------|
| `--cwd <dir>`          | `process.cwd()`                                                          | Plugin directory.                                   |
| `--port <num>`         | `3000` (or `$PORT`)                                                      | Backend HTTP port.                                  |
| `--frontend-port <num>`| `5173` (or `$FRONTEND_PORT`)                                             | Port of the app you open in the browser. |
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
`myTeamGrantTypes`). `guest` is the real anonymous caller. If a procedure
works for `editor` here, it works for a team-scoped user in production.

The rows are seeded idempotently on every boot and only when dev auth is
on. A role you change on a persona in the Teams or Roles UI survives a
restart.

A small **Dev** tab at the top edge of the app shows the current persona and
switches it without a restart (it sets a `checkstack_dev_persona` cookie that the
dev backend reads on every request). From a terminal, send the cookie yourself:

```bash
# As the viewer persona: reading works, a manage procedure is refused (403).
curl -X POST http://localhost:3000/api/widget/createItem \
  -H 'content-type: application/json' \
  -H 'cookie: checkstack_dev_persona=viewer' \
  -d '{"json": {"name": "demo"}}'
```

> [!NOTE]
> The persona only decides who the request runs as. Whether the page or
> procedure is allowed is still declared where it always is: the route's
> `gate`, the contract's `access` rules and `instanceAccess` mode. See
> [Teams](/checkstack/developer-guide/backend/teams/) for how to choose them.

## Hitting your plugin

By default auth is the `admin` persona, so any browser tab or curl invocation
against `http://localhost:3000/api/<pluginId>/...` authorizes as the dev user
with full access (use `--as` or the cookie above for anyone else). To test
from curl:

```bash
curl -X POST http://localhost:3000/api/widget/listItems \
  -H 'content-type: application/json' \
  -d '{"json": {}}'
```

oRPC's `RPCHandler` accepts JSON envelopes; the
[`@orpc/client`](https://orpc.unnoq.com/) packages produce them
automatically if you wire a typed client.

## Logs

The backend logs to your terminal in the format of production. Set `LOG_LEVEL=debug`
to see more, for example every request.

## Database state

Your migrations run at every start. After you change `schema.ts`, run
`bun run generate` and save: the new migration is applied with the restart. See
[Database schema](/checkstack/developer-guide/backend/drizzle-schema/).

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

`@checkstack/dev-server` brings the platform. Make sure it is in your
`devDependencies` and run `bun install` again.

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
