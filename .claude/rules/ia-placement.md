# IA placement: every route has a place in the tree

Every frontend route is placed in the fixed information architecture (IA) in
`core/common/src/ia.ts`. Placement is declared ONCE, as data, on the route spec
in the owning plugin's `*-common/src/routes.ts`. The sidebar, breadcrumbs,
active state and legacy redirects are derived from it. Do not invent a menu
group, a second nav entry, or a hard-coded path.

## Rules

1. **Every route declares `ia`** (required by the type). One of:
   - `{ parent: IaNodes.<node>, label, icon, order?, keywords? }` - a page users
     navigate to on its own. `icon` is a Lucide icon name and is required for a
     listed entry; `listed: false` drops the entry and the icon.
   - `{ parentRoute: "<key>", label }` - a detail / create / edit page. Breadcrumbs
     and sidebar active state run through the parent route. `parentRoute` is a
     LOCAL route key of the same `createRoutes` call (the compiler checks it); for
     a route of another plugin pass the route object
     (`parentRoute: catalogRoutes.routes.systemDetail`).
   - `{ exempt: "public" | "auth-flow", reason }` - only for anonymous pages
     and sign-in flows.
2. **Flat-noun URLs.** Plugins bundled with Checkstack mount at the reserved
   nouns in `RESERVED_MOUNT_NOUNS` (`/systems`, `/health-checks`, `/incidents`,
   `/settings`, ...). A plugin installed at runtime may not: the plugin registry
   rejects its routes under a reserved noun, so it mounts at its default
   `/<pluginId>`. Never add a noun to `RESERVED_MOUNT_NOUNS` to work around a
   placement without a design decision.
3. **Configuration lives under `/settings/<page>`** in the right audience
   section: `settingsPersonal` (you), `settingsOrganization` (managers),
   `settingsPlatform` (admins). A settings page is declared ONCE as a
   `defineSettingsPage` descriptor in `*-common/src/settings.ts` and its routes
   are synthesized from it: `/settings/<id>`, `/settings/<id>/:section`, a route
   per `section.route` and per `subRoutes[]` entry. The IA node comes from
   `group`; label, order, keywords and icon from the descriptor. NEVER hand-write
   a settings `RouteSpec`; the one exception is another plugin's page below a
   settings page (`parentRoute` to it, never listed), such as
   `/settings/team-channels/:teamId/new`. Export the routes with
   `settingsRouteMap(page)` (combine with `mergeRoutes` when the plugin also has
   other routes). Route ids are persisted, so a page that already shipped keeps
   its keys through `routes: { page, section, legacy }`, `section.route: { key,
   legacy }` and `subRoutes[].key`; a new page needs none.
   Settings show only what you can change: an Organization or Platform section
   gate names the manage-level rule, the contract procedure that writes, or a
   team capability, never a read rule (a read-only caller sees no such page;
   `check:manage-capabilities` enforces it). A page every signed-in user can open
   belongs in Personal, not Platform.
3a. **A setting has exactly one owner.** A setting more than one plugin needs
   (an outbound proxy used by the update check AND usage reporting) is owned by
   a plugin of its own (e.g. `outbound-proxy`), listed in
   `SHARED_SETTING_OWNERS`, with its own settings page named after the setting,
   never by one of its consumers and never as a section on a consumer's page.
   Test: "if plugin A were removed, would plugin B lose a setting it needs?" If
   yes, the setting is misplaced. When a request says "for X and Y", name the
   owning package in the plan before building. `scripts/settings-ownership.test.ts`
   fails when a plugin uses another plugin's `defineSettings` definition.
4. **Sentence-case glossary labels** ("Health checks", not "Health Checks").
   The same thing has the same name everywhere. A route carries no label, group
   or icon outside `ia`.
5. **One `gate` per route.** `PluginRoute` takes a required `gate` (a serializable
   `Gate` from `@checkstack/common`: `{ procedure }`, `{ anyRule }`,
   `{ signedIn }`, `{ managesAnyTeam }`, `{ inAnyTeam }`, `{ public }`,
   `{ all }`, `{ any }`). The SAME gate guards the route and shows its sidebar
   entry, the settings landing and the command palette. See `rlac.md`.
6. **One listed entry per feature.** Management is a mode of the landing page,
   not a second "Manage X" entry. A `/config` page is rejected by `check:ia`;
   fold configuration into the landing page instead.
7. **Never hard-code a path.** Use `resolveRoute(fooRoutes.routes.x, params)` in
   frontends AND backends (notification links, OAuth return URLs, emails).
8. **Never break an old URL or route id.** When you change a path, add the old one
   to `legacy: [...]` on the route spec (or the descriptor's `routes.legacy`,
   `section.route.legacy`, `subRoutes[].legacy`), or a function redirect in
   `createFrontendPlugin({ redirects })` when the target depends on the query.
   Add the row to `scripts/ia-redirect-table.test.ts`. Route ids are stored
   (starred pages, findability counters); `scripts/route-stability.test.ts`
   compares every id, path, legacy path, chrome and listing against
   `scripts/fixtures/route-baseline.json`.
8a. **Breadcrumb and sidebar name the same area.** The breadcrumb follows `ia`,
   the sidebar follows the address (`/settings/...` shows the settings sidebar).
   A route whose placement leads to Settings lives under `/settings`, and no
   other route does. `check:ia` reports `sidebar-area-mismatch`.
9. **Keep RLAC gates.** Moving a route never loosens its gate (see `rlac.md`);
   `scripts/gate-visibility-matrix.test.ts` evaluates every route and settings
   section gate for each kind of caller against the recorded verdicts.
10. **Tour anchors** come from `navAnchor(IaNodes.x)`, `navAnchor(fooRoutes.routes.y)`
    or `navAnchor(descriptor)`, never a hand-typed `"nav:..."` string.

## Checks

- `bun run check:ia` - valid parents, no duplicate or shadowed paths, valid
  mounts, sentence-case labels, no parent cycles, no `/config` pages. A
  missing `ia`, a nav entry without a listed placement, a bad `parentRoute` key
  or a settings group mismatch are type errors now, not audit findings.
- `bun run check:manage-capabilities` - every route and settings gate still
  covers the team capability of the team-scopable types it manages.
- `bun run test scripts/route-stability.test.ts scripts/gate-visibility-matrix.test.ts`
  - route ids and per-caller verdicts did not drift.
- `bun run test scripts/ia-redirect-table.test.ts` - every legacy path
  redirects to the expected new path.

Docs: `docs/src/content/docs/developer-guide/frontend/information-architecture.md`
and `routing.md` in the same folder.
