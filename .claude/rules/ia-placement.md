# IA placement: every route has a place in the tree

Every frontend route is placed in the fixed information architecture (IA) in
`core/common/src/ia.ts`. Placement is declared ONCE, as data, on the route spec
in the owning plugin's `*-common/src/routes.ts`. The sidebar, breadcrumbs,
active state and legacy redirects are derived from it. Do not invent a menu
group, a second nav entry, or a hard-coded path.

## Rules

1. **Every route declares `ia`.** One of:
   - `{ parent: IaNodes.<node>, label, order?, listed?, keywords? }` - a page
     users navigate to on its own.
   - `{ parentRoute: "<plugin>.<route>", label }` - a detail / create / edit
     page. Breadcrumbs and sidebar active state run through the parent route.
   - `{ exempt: "public" | "auth-flow", reason }` - only for anonymous pages
     and sign-in flows.
2. **Flat-noun URLs.** Core plugins mount at the reserved nouns in
   `RESERVED_MOUNTS` (`/systems`, `/health-checks`, `/incidents`, `/settings`,
   ...). A plugin not listed for a noun mounts at its default `/<pluginId>`.
   `createRoutes` throws on a violation; never add a plugin to
   `RESERVED_MOUNTS` to work around it without a design decision.
3. **Configuration lives under `/settings/<page>`** in the right audience
   section: `settingsPersonal` (you), `settingsOrganization` (managers),
   `settingsPlatform` (admins). Settings show only what you can change: an
   Organization or Platform page is gated on the manage-level rule, the contract
   procedure that writes, or a team capability, never on a read rule (a
   read-only caller sees no such page; `check:manage-capabilities` enforces it). A page every signed-in user can open belongs
   in Personal, not Platform. The `defineSettingsPage({ group })` and the
   route's `ia.parent` must name the same section (`check:ia` enforces it).
4. **Sentence-case glossary labels** ("Health checks", not "Health Checks").
   The same thing has the same name everywhere. `nav` carries only `icon`,
   `accessRule`, `manageCapability` and `isVisible`; never a label or group.
5. **One listed entry per feature.** Management is a mode of the landing page,
   not a second "Manage X" entry. New `/config` pages are not allowed; the
   interim ones are allowlisted in `scripts/check-ia-placement.ts` until they
   fold into their landing page.
6. **Never hard-code a path.** Use `resolveRoute(fooRoutes.routes.x, params)` in
   frontends AND backends (notification links, OAuth return URLs, emails).
7. **Never break an old URL.** When you change a path, add the old one to
   `legacy: [...]` on the route spec, or a function redirect in
   `createFrontendPlugin({ redirects })` when the target depends on the query.
   Add the row to `scripts/ia-redirect-table.test.ts`.
8. **Keep RLAC gates.** Moving a route never drops its `accessRule` or
   `manageCapability` (see `rlac.md`).

## Checks

- `bun run check:ia` - every route has a valid placement, no duplicate or
  shadowed paths, valid mounts, sentence-case labels, no new `/config` pages.
- `bun run check:manage-capabilities` - management gates still match the
  backend after a move.
- `bun run test scripts/ia-redirect-table.test.ts` - every legacy path
  redirects to the expected new path.

Docs: `docs/src/content/docs/developer-guide/frontend/information-architecture.md`,
`routing.md` and `ia-migration.md` in the same folder.
