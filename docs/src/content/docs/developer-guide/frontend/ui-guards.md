---
title: "UI guards"
description: "The CI guards that keep the Checkstack UI consistent: Porcelain style lint, story coverage, Storybook checks, docs UI paths and gated reads."
---

The Porcelain redesign comes with a set of automated guards so the UI stays flat, token-based, documented in Storybook, accessible, correctly described in the docs, and never shows an empty state for a read that failed or was refused. Each guard is a root script that CI runs on every pull request. This page explains what each one checks, how to run it locally, and how to fix a failure.

| Guard | Command | CI job |
|---|---|---|
| Porcelain visual rules | `bun run lint` (rule `checkstack/porcelain-visual-rules`) | Lint |
| No raw ids in the UI | `bun run lint` (rule `checkstack/no-raw-id-display`) and the E2E id-leak guard | Lint, E2E |
| No ids as names on the server | `bun run lint` (rule `checkstack/no-id-as-name`) | Lint |
| No ids in messages | `bun run lint` (rule `checkstack/no-id-in-message`) | Lint |
| Story coverage | `bun run check:story-coverage` | Repository checks |
| Storybook render and accessibility | `bun run storybook:test` in `core/ui` | Storybook |
| Menus in popovers | `bun run test scripts/popover-menus.test.ts` | Unit tests |
| Docs UI locations | `bun run check:docs-ui-paths` | Repository checks |
| UI kit consistency | `bun run check:ui-kit` (also `bun run test scripts/ui-kit-consistency.guard.test.ts`) | Repository checks, Unit tests |
| UI kit prop names | `bun run test scripts/ui-prop-names.test.ts` | Unit tests |
| Page frame | `bun run test scripts/page-frame.test.ts` | Unit tests |
| No false all-clear | `bun run test scripts/no-false-all-clear.test.ts` | Unit tests |
| Gated query usage | `bun run test scripts/gated-query-usage.test.ts` | Unit tests |
| Slot reads | `bun run test scripts/slot-reads.test.ts` | Unit tests |
| Procedure access parity | `bun run test scripts/procedure-access-parity.test.ts` | Unit tests |

## Porcelain visual rules

The ESLint rule `checkstack/porcelain-visual-rules` flags Tailwind classes that break the Porcelain visual language. It ships in the published package [`@checkstack/eslint-plugin`](https://github.com/enyineer/checkstack/tree/main/core/eslint-plugin), so third-party plugins run the same check. Every message names the token to use instead.

| Family | Flagged | Use instead |
|---|---|---|
| Gradients | `bg-gradient-*`, `bg-linear-*`, `from-*`, `via-*`, `to-*` | a flat surface: `bg-surface`, `bg-surface-inset` |
| Shadows | `shadow-sm` ... `shadow-2xl`, `shadow-[...]`, `drop-shadow-*` | a 1px `border border-border`; floating layers use `shadow-float` |
| Blur filters | `backdrop-blur*`, `blur-*` | an opaque surface (`bg-surface`, `bg-popover`) |
| Glow, aurora | any class containing `glow` or `aurora` | `StatusGlyph`, `StatusBadge` and the status tokens |
| Palette colors | `bg-violet-500`, `text-blue-400/50`, `text-white` | status tokens, `text-link`, `text-ink`, `text-muted-foreground` |
| Hard-coded colors | `bg-[#7c3aed]`, `text-[rgb(...)]` | a token class (values using `var(--token)` pass) |
| Pills and circles | `rounded-full` | `rounded` / `rounded-md` (controls), `rounded-lg` (cards) |
| Status stripes | `border-l-2` ... `border-l-9`, `border-s-*`, `border-l-[3px]` | a `StatusGlyph` or `StatusBadge` next to the text |
| Infinite animations | `animate-pulse`, `animate-spin`, `animate-ping`, `animate-bounce` | a static indicator, or the motion guard |
| Large radii | `rounded-xl`, `rounded-2xl`, `rounded-3xl`, `rounded-t-xl` | `rounded-lg` (6px) at most |
| Tinted primary fills | `bg-primary/10`, `bg-primary/[0.08]` (solid `bg-primary` and `hover:bg-primary/90` stay allowed: that is the ink button) | `bg-hover`, `bg-surface-inset`, or `text-link` for selection |
| Eyebrows | `uppercase` with text of 12px or less or wide tracking; `font-mono` with wide tracking and small text. Allowed: `uppercase font-mono text-xs` without wide tracking (code-like tokens such as log levels) | sentence case, `text-xs font-medium text-muted-foreground` |
| Emoji | any emoji in JSX text or a string literal | a lucide icon, `StatusGlyph` or plain words |
| Hard-coded colors in strings | `"#7c3aed"`, `"rgb(...)"`, `"color: #fff"` in a plain string or SVG prop | a token class or `hsl(var(--token))` |

The rule reads JSX `className` values, the arguments of `cn`, `clsx`, `cva`, `twMerge`, `twJoin`, `classNames` and `tv`, and the initializers of variables and properties named like class containers (`*Class`, `*ClassName`, `*Classes`, `*Styles`, `*Chip`, `*Pill`, `*Variants`, `*Tone`). It also checks any other string whose tokens look like Tailwind utilities, whatever the variable is called, so a constant such as `toolCardShell` is covered. A string counts as a class string when it is not a URL or path and at least 60% of its tokens are utility-shaped. Prose, URLs, ids and plain words such as `blur` never match. Emoji and hard-coded colors are checked in every string and in JSX text.

Token-definition files (the theme source and the code editor's syntax palette) may hold raw hex values: set the rule option `allowHardcodedColors: true` for those files in `eslint.config.mjs`. A color value that is user data (a color input's default) takes a targeted disable with a reason.

Two escape hatches exist:

- **Avatars** may be round. Put `rounded-full` on an element whose name contains `Avatar`, on an element with a `data-avatar` attribute, or inside a function or variable whose name contains `avatar`.
- **Animations** pass when the class sits behind the motion guard in the same expression. When the guard lives elsewhere, disable the line with a reason after `--`:

```tsx
<Loader2 className={cn("size-4", !isLowPower && "animate-spin")} />

// eslint-disable-next-line checkstack/porcelain-visual-rules -- the parent unmounts this spinner when isLowPower
<Loader2 className="size-4 animate-spin" />
```

In the monorepo the rule runs at `error` on `core/*-frontend/src`, `plugins/*-frontend/src` and `core/ui/src` (stories are excluded), so `bun run lint` fails on any new violation.

To use the rule in a third-party plugin:

```js
// eslint.config.mjs
import checkstack from "@checkstack/eslint-plugin";

export default [checkstack.configs.recommended];
```

## UI kit consistency

`bun run check:ui-kit` (and the unit test `scripts/ui-kit-consistency.guard.test.ts`) keeps frontend code on the shared components from [the UI kit](/checkstack/developer-guide/frontend/ui-kit/). It scans every `.tsx` file of `core/*-frontend`, `core/frontend` and `plugins/*-frontend` (stories and tests excluded) against a table of rules in `scripts/ui-kit-consistency.logic.ts`. Each rule names the hand-rolled pattern and what to use instead; the failure message repeats both.

| Rule | Flags |
|---|---|
| `raw-button` | a `<button>` with a `className` |
| `raw-dl`, `raw-details`, `raw-table`, `raw-pre`, `raw-kbd`, `raw-textarea`, `raw-radio` | the raw element (`type="radio"` for radios) |
| `raw-clipboard` | `navigator.clipboard` |
| `date-fns-relative`, `date-fns-format` | calls of `formatDistanceToNow`-style and `format` imported from `date-fns` (also scanned in plain `.ts` logic modules, together with `hardcoded-locale`) |
| `hardcoded-locale` | `"en-US"` passed to `toLocale*` or `Intl` |
| `status-fill-as-text` | `text-status-ok` (a fill hue) used as text; use the `-text` token |
| `tinted-status-fill` | `bg-warning/10`, `bg-status-down/5` and similar tints |
| `hover-drift` | `hover:bg-accent`, `hover:bg-muted` |
| `spin-outside-spinner` | `animate-spin` outside `core/ui` |
| `field-error-p` | a `<p>`, `<span>` or `<div>` with `text-xs|sm` and `text-destructive` |
| `loading-paragraph` | JSX text such as `Loading teams...` |
| `raw-subheading` | an `<h3>` or `<h4>` with a `className` |
| `bordered-surface` | a rounded, bordered, opaque, padded `div`-like box |
| `unmarked-link` | a class string with `text-primary` and an underline, or `text-link` that is underlined only on hover |
| `raw-enum-text` | `.replace("_", " ")` and `.replaceAll("_", " ")`: a stored value shown as text |
| `raw-severity` | a stored severity shown as it is stored (`{incident.severity}`); use the label function of the plugin that owns it |
| `break-all` | `break-all`; it splits words that would fit on the next line |
| `disclosure-without-chevron` | a `triggerProps` button in a file that draws no chevron |
| `local-back-link` | a component named `BackLink`, or a `Link` that wraps `ArrowLeft` |
| `raw-action-icon` | `Trash`, `Trash2`, `Pencil`, `Edit` and their variants imported from `lucide-react` |
| `small-text` | text below 12px: `text-[11px]`, `fontSize={10}` |
| `raw-cancel` | a button whose only word is "Cancel" |
| `raw-save-changes` | a hand-written "Save changes" button, or a `SaveChangesButton` whose `dirty` is a constant. The button of an edit dialog is off until something changed |
| `save-words` | a save button with words of its own ("Save limit"), or `saveLabel` |
| `raw-link-class` | `text-link` with an underline in a class string; use `linkClass` |
| `raw-alert-icon` | an icon as the first child of `Alert` |
| `big-number` | display size with tabular digits, or a `KpiValue` in the code typeface |
| `view-all` | "View all" outside `SectionCardAction` |
| `search-words` | a placeholder that starts with "Search", "Filter" or "Find"; `searchPlaceholder`, `anyLabel` |
| `header-words` | a column headed "Actions", "Owner", "State", "Title" and the like |
| `hidden-focus` | a button or link with `outline-none` and nothing in its place |

`unmarked-link`, `raw-enum-text`, `break-all`, `disclosure-without-chevron` and the rules from `raw-action-icon` down also hold for `core/ui` itself (`KIT_RULES` is the exact list); the kit is otherwise free to write raw elements.

Every violation fails.

A spot that must stay raw (a diff renderer's `<pre>`, a canvas node) carries a comment on its line or the line above. The reason is required:

```tsx
{/* ui-kit-allow: raw-pre side-by-side diff rendering, one row per line */}
<pre className="...">{line}</pre>
```

## UI kit prop names

`scripts/ui-prop-names.test.ts` reads the props of everything `@checkstack/ui` exports, with the types the compiler sees, and fails on a name outside [the rules of the kit](/checkstack/developer-guide/frontend/ui-kit/#names-of-props): a busy word other than `pending`, an `onChange` that passes a value, an `aria-label` in a props type of the kit, a `tone` with a word that is not in `Tone`, a `label` that no one can see, and so on. It has no baseline. Rename the prop; there is no marker to allow one.

It also fails on an `aria-*` attribute on a kit component that does not take it, for example `<Toggle aria-label="...">`. TypeScript accepts every attribute with a hyphen, so the name would be lost without an error.

```bash
bun run test scripts/ui-prop-names.test.ts
```

## Page frame

`scripts/page-frame.test.ts` keeps every page in the frame of [the UI kit](/checkstack/developer-guide/frontend/ui-kit/#the-page-frame). An exception names a file and a reason, and an exception that no longer applies fails too.

| Rule | Do this instead |
|---|---|
| A detail page reports no name | Call `useBreadcrumbLabel` with the object's name |
| Two pages of the menu share a label | Give each its own `ia.label` ("Notifications" and "Notification settings") |
| A page writes "Settings > ..." as text | `SettingsLink` with the page definition |
| A "New x" button outside the header | `createAction`, or `usePageCreateAction` in a tab. An empty state may carry it with `ownsCreateAction`. |
| A detail page without `status` | Pass `status` to `PageLayout` |
| A page draws its own `<button>` | `Button` |
| A scrolling box above the page keeps the shell's top offset | Set `[--shell-top-offset:0px]` on it |

`core/e2e/tests/page-frame.spec.ts` checks in a browser that no route is wider than 390 or 320 px, that the title is the first thing under the top bar, and that the open settings entry is on the screen. Its routes come from the route baseline, so a new page is covered at once. `bun run check:ia` fails when a page's address hides a section of a settings page, and names both.

## Settings pages

`scripts/card-in-section.guard.test.ts` keeps all pages under `/settings` alike:

- A page built with `SettingsPageLayout`, and every component it draws, uses `SettingsSection` and no `Card`. A box inside a section is a `Panel`.
- No such page sets a page width of its own. `width` is `"form"` or `"table"`.
- A page below a settings page (`subRouteLoads`) passes `maxWidth="full"` to every `PageLayout`, also while it loads.

`scripts/settings-visibility.test.ts` fails when the name of a settings page is too long for the sidebar.

## Story coverage

`bun run check:story-coverage` requires every exported React component under `core/ui/src/components` to be imported by a story in `core/ui/stories/`, or to be named after a story file (`Card.stories.tsx` covers `Card`). There is no allowlist: an internal part (a field renderer, a sub-part of `Select`) gets a story of its own that renders it, and a part used only inside its own module is not exported at all.

Stories are typechecked with the rest of the code: every package that ships a `stories/` folder lists it in its tsconfig `include` (`core/ui` also lists `.storybook`), so `bun run typecheck` fails when a story uses a prop, variant or export that no longer exists. `scripts/stories-typechecked.test.ts` fails when a package leaves its stories out. For a new component, write the story:

```tsx
// core/ui/stories/status/StatusGlyph.stories.tsx
import type { Meta, StoryObj } from "@storybook/react";
import { StatusGlyph } from "../src/components/StatusGlyph";

const meta: Meta<typeof StatusGlyph> = {
  title: "Components/Display/StatusGlyph",
  component: StatusGlyph,
  tags: ["autodocs"],
};
export default meta;

export const Up: StoryObj<typeof StatusGlyph> = { args: { status: "up" } };
```

## Storybook render and accessibility checks

The Storybook CI job builds the static Storybook of `@checkstack/ui` and renders every story in Chromium, once in the light and once in the dark theme:

- A story that throws (or never finishes rendering) fails.
- axe-core checks the page, open menus, dialogs and toasts included, against WCAG 2.x A and AA. Every violation fails: there is no baseline and no per-story opt-out.
- Every story opens once more on an emulated phone, where each control must give a finger 44 by 44 px (`touch-target`). A small control with an invisible hit area around it passes, and so does a link or button inside a sentence. Stories whose controls are still too small are listed in `TOUCH_PENDING` (`storybook-a11y.logic.ts`); an entry that is no longer needed fails.
- A story shows what its name says (see [Stories that show their state](#stories-that-show-their-state)).
- On a 320px wide phone no story may be wider than the window (`story-too-wide`). Components that do not fit yet are listed in `NARROW_PENDING` (`story-state.logic.ts`); an entry that is no longer needed fails.
- A story that fails is checked once more with a longer settle time before it counts, because async content (Monaco, virtualized lists) can make single axe runs differ.

Run it locally from `core/ui`:

```bash
bun run playwright:install          # once, at the repo root
bun run storybook:build
bun run storybook:test
bun run storybook:test -- --filter=components-display-card --themes=light
bun run storybook:test -- --only=touch
```

The preview sets `parameters.a11y.test` to `"error"` for every story, which also makes the Storybook a11y panel fail on a violation. A story may not override it (`storybook-a11y.logic.test.ts` fails on `a11y: { test: "off" }` or `"todo"`). Fix the component, or the story's misuse of it: label every control, give a scrollable region a focusable, named container, and keep text at 4.5:1 without dimming it with opacity.

### Stories that show their state

The runner reads what each story shows and compares it with the story's name. The rules are in `core/ui/scripts/story-state.logic.ts`:

| Rule | Fails when |
| --- | --- |
| `story-blank` | Nothing is drawn. When that is right, say why in `parameters.rendersNothing`: a note then appears on the canvas. |
| `story-not-blank` | `rendersNothing` is set, but the story draws something. |
| `story-theme` | The theme picked in the toolbar does not reach `useTheme()`. |
| `story-state-<state>` | The name promises a state (dark, open, error, loading, disabled, success) and the story does not show it. |
| `story-raw-status` | A status badge prints a stored value such as `in_progress` instead of a word. |
| `story-same-picture` | Two stories of one component look identical. |

Use these parameters and helpers to reach the state:

```tsx
import { LightAndDarkPanes } from "./support/ThemePane";
import { pressToOpen } from "./support/play";

// Presses the button named "Open dialog" and waits for the overlay.
export const Default: Story = { render: () => <Demo />, play: pressToOpen({ name: "Open dialog" }) };

// Dark, whatever the toolbar says. A `dark` or `light` class on a div does not do this.
export const DarkTheme: Story = { parameters: { themePane: "dark" }, render: () => <Demo /> };

// Both themes side by side.
export const LightAndDark: Story = { render: () => <LightAndDarkPanes><Demo /></LightAndDarkPanes> };

// A layout that needs a 1440px window ("phone" is 390px).
export const SectionIndex: Story = { globals: { viewport: { value: "wide" } }, render: () => <Demo /> };
```

A story about a width that no phone has carries `parameters.widerThanPhone` with the reason.

`bun run check:storybook` at the repo root builds the static Storybook and runs this check; `bun run check` includes it.

## Docs UI locations

`bun run check:docs-ui-paths` scans `docs/src/content/docs/**` for the places where the docs say where something is in the app:

- **App paths**: inline code such as `` `/settings/secrets` `` and app URLs such as `http://localhost:3000/systems/<id>`. A path whose first segment is an app mount is matched against the route patterns; `:param`, `<param>`, `{param}` and a trailing `...` match any value. Paths under other prefixes (`/api`, `/rest`, `/proc`) are not app pages and are ignored.
- **Legacy paths**: a path that matches a route's `legacy:` entry or a plugin's function redirect (for example `/auth/settings`) still opens the right page, but a link should use the canonical URL. A legacy path FAILS the check unless the same line says it redirects (for example "old `/auth/settings` links redirect to Settings > Access"), which documents the redirect on purpose; the report counts those as documented redirects.
- **Breadcrumbs**: bold sequences such as `**Settings > Integrations**` are validated against the IA tree labels (level-1 nodes, the settings sections, every route's `ia.label` and its page `sections`). A phrase is valid when it is an in-order subsequence of a real trail, so `Settings > Integrations` matches Settings > Organization > Integrations. Only phrases whose first word is a node label (Settings, Systems, ...) are checked; a phrase that names a runtime value (a system's name) must not be bold.
- **Locations in source text**: the same breadcrumb check runs over the text the app itself shows or serves (API descriptions, AI guidance, error and help messages) in `core/*/src` and `plugins/*/src`, bold or not, so a message never sends a user to a page that does not exist. A sequence starting with `Settings >` is matched; comments and tests are skipped. When the last label runs on into the sentence ("Settings > Integrations to connect"), a leading run of its words must match.

The script imports the real `createRoutes(...)` exports of `core/*-common/src/routes.ts` and `plugins/*-common/src/routes.ts`, so plugin mounts (such as `/settings` for the auth routes), `legacy` paths, function redirect arrays (`{ from, to }`) and `ia` placements are exactly what the app uses. The landing path of every level-1 IA node (`IA_LEVEL1` and `IA_SETTINGS` in `core/common/src/ia.ts`, such as the root `/`) is valid too; there is no hand-kept route list. A docs path that matches no route, or a breadcrumb that matches no IA trail, fails the check (locally and in CI):

```bash
bun run check:docs-ui-paths
```

When you move or rename a page, update the docs that name its path in the same pull request.

## Read guards

Four guards keep every frontend read gated and every empty state honest. The
model behind them is described in
[Query error vs empty](/checkstack/developer-guide/frontend/list-states/#query-error-vs-empty)
and [Access gating](/checkstack/developer-guide/frontend/access-gating/#reads-usegatedquery).
Each scans the whole repository; run one with `bun run test <file>`.

### No false all-clear

`scripts/no-false-all-clear.test.ts` fails when a component renders an empty
state next to a read whose `error` state it never handles. A read is a
variable bound to `<client>.<proc>.useGatedQuery(...)`, `useAllPagesQuery(...)`
or `useGatedCustomQuery(...)`. An empty state is a JSX element whose name ends
in `EmptyState`, an attribute such as `emptyTitle`, `emptyMessage`,
`emptyText`, `emptyLabel`, `emptyDescription`, `emptyState` (or `empty` on
anything but `QueryBoundary`), or JSX text that opens with "No " and a word
("No open problems"). A read counts as handled when the same declaration
compares its `state` with `"error"`, or passes the read itself on (for example
`<QueryBoundary query={read}>`). A component that hands the read's data, not
the read, to another component of the same file that renders an empty state
is a violation too.

The typical failure is falling back to an empty value:

```tsx
// Fails: a 403 or a 500 renders "No incidents yet".
const incidents = client.listIncidents.useGatedQuery({ limit: 20, offset: 0 });
const items = readyData(incidents)?.items ?? [];
return items.length === 0 ? <ListEmptyState resource="incidents" /> : <List items={items} />;
```

Fix it by handing the read to `QueryBoundary`, or by switching on `state` and
rendering `QueryErrorState` for `error` and nothing for `denied`:

```tsx
return (
  <QueryBoundary
    query={incidents}
    resource="incidents"
    empty={{ description: "Report an incident when something breaks." }}
    isEmpty={(data) => data.items.length === 0}
  >
    {(data) => <List items={data.items} />}
  </QueryBoundary>
);
```

A read that provably cannot fail into the empty state may opt out with a
comment on the line(s) above it, naming the reason:

```tsx
// false-all-clear-safe: the empty text is a picker hint, not a status claim
const teams = client.getMyTeams.useGatedQuery();
```

### Gated query usage

`scripts/gated-query-usage.test.ts` fails when a frontend reads around the
gate: it imports TanStack's own `useQuery`, `useQueries`, `useInfiniteQuery`,
`useSuspenseQuery`, `useSuspenseQueries` or `useSuspenseInfiniteQuery`
(from `@tanstack/react-query` or `@checkstack/frontend-api`), or it calls
`useAccessFactQuery` on anything but the caller's own access facts on the
`AuthApi` client. Fix it with the plugin client's `useGatedQuery`, or with
`useGatedCustomQuery`, `useGatedQueries`, `useGatedInfiniteQuery` or
`useAllPagesQuery` for a read that is not one procedure call. A type-only
import is allowed. There is no opt-out.

### Third-party types

`scripts/third-party-types.test.ts` follows every export of every plugin-facing
package, through inferred and non-exported types, and fails when one names a
type of a library that is not on its reasoned list. The message names the file,
the declaration, the library and the export that makes it public. Declare a
Checkstack type with what a plugin needs instead; see
[Libraries in the plugin API](/checkstack/developer-guide/architecture/api-versioning/#libraries-in-the-plugin-api).

### Slot reads

`scripts/slot-reads.test.ts` follows every slot registration
(`createSlotExtension`, `ext.slot` / `ext.metadata` / `ext.headless` /
`ext.dashboardWidget`, `defineSystemTab`, `defineSystemTabSection`,
`defineDashboardDataSource`, ...) to the code it renders and runs: its
component or lazy `load` target, its metadata hooks, and transitively every
component and hook they use, across packages. It fails when that code reads a
procedure the registration declares in neither `reads` nor `optionalReads`.
Fix it by adding the procedure (or the shared component's exported read list,
such as `...resourceManagedByReads`) to the right list; see
[Declaring what a contribution reads](/checkstack/developer-guide/frontend/extension-points/#declaring-what-a-contribution-reads).

### Procedure access parity

`scripts/procedure-access-parity.test.ts` runs every contract procedure
against every kind of caller (admin, a rule holder, a team member, a guest)
through the one procedure evaluator (`planProcedureAccess` /
`decideProcedureAccess` in `@checkstack/common`) that both the real access API
and the test personas use. It fails when the evaluator throws for a
procedure, admits a guest to a signed-in-only procedure, refuses an admin, or
plans a team-fact request for a guest (who holds no team grants). Fix the procedure's contract metadata
(`userType`, `access`, `instanceAccess`) or the evaluator, never the persona.

## Loading and failing

`scripts/load-errors.guard.test.ts` keeps four things the same everywhere:

- No screen uses `extractErrorMessage` or prints `error.message`. Render `QueryErrorState`, or use `userFacingErrorText({ error })` from `@checkstack/common` for a toast or a line under a form.
- No screen words a failed read itself ("Couldn't load ...", "Retry"). `QueryErrorState` does, `compact` for one line. An exception names the file and the reason.
- No file under `pages/` uses `LoadingSpinner`. Use `QueryBoundary kind` or `LoadingSkeleton`.
- Every connection test answers through `runConnectionTest` or `toConnectionTestResult`.

```tsx
import { userFacingErrorText } from "@checkstack/common";

setError(userFacingErrorText({ error, fallback: "Could not save the schedule." }));
```

## No raw ids in the UI

A record's id (a UUID) is never what a user should read. Two guards keep ids out of the UI where a name or title belongs.

**Static: `checkstack/no-raw-id-display`.** The rule checks `.tsx` files in every `*-frontend` package and in `@checkstack/ui`. It flags an id-shaped expression (`x.id`, `teamId`, `x.someId`, `ids.join(", ")`, a template literal containing one) in a display position: a JSX text child, a text prop (`label`, `title`, `placeholder`, `description`, `tooltip`, `aria-label`, ...) or a `label`/`title`/`description` property of an object literal. It also flags any fallback that ends in an id, wherever it is written:

```tsx
const label = person.name ?? person.id;        // flagged
const userName = names.get(userId) ?? userId;     // flagged

<>
  <span>{team.id}</span>                {/* flagged */}
  <Row title={`Team ${teamId}`} />      {/* flagged */}
  <Row key={team.id} value={team.id} /> {/* fine: key and value are not text */}
</>
```

`key`, `value`, `id`, `htmlFor`, `href`/`to`, `data-*`, query keys, function arguments and comparisons are never flagged.

**Static: `checkstack/no-id-as-name`.** The same rule for the server side: backend, common, backend API and satellite sources. An id written in a name's place ends up in stored titles, notifications, mails, chat cards, phone calls and AI answers. It flags:

```ts
const name = names.get(systemId) ?? systemId;   // flagged, also with || and ?:
let systemName = systemId;                      // flagged: an id as a first guess
const row = { displayName: record.userId };     // flagged
const template = "{{ system.name | default(system.id) }}"; // flagged
```

When a record cannot be named, leave the name out so the receiver can use the last one it knows, or say so with the shared helper:

```ts
import { unknownName } from "@checkstack/common";

const name = names.get(systemId) ?? unknownName({ thing: "system" }); // "Unknown system"
```

Log calls (`logger.*`, `log.*`, `console.*`) are not flagged, because operators need the id there. Neither are technical names such as a package or queue name, or a lookup in an id translation map (its name contains `Ids`, `alias` or `legacy`).

**Static: `checkstack/no-id-in-message`.** A sentence a person reads must not hold a record id either: an error message shows up in a toast, a mail, a chat reply, a phone call or an AI answer. The rule reads the same server sources. It flags:

```ts
throw new ORPCError("NOT_FOUND", { message: `System ${systemId} not found` });
return { summary: `Would resolve incident ${config.incidentId}.` };
```

Use the record's name when you have it, else say it without the id. A machine that needs the id gets it as structured data:

```ts
import { noLongerExistsText } from "@checkstack/common";

throw new ORPCError("NOT_FOUND", {
  message: noLongerExistsText({ thing: "system" }), // "This system no longer exists."
  data: { systemId },
});
```

`notFound({ what, id })` from `@checkstack/backend-api` does this for you. For a plain `Error`, pass the id as `{ cause: { systemId } }`.

The rule reads a text only where it is a message: the argument of an error constructor or `super()`, of `badRequest`, `notFound` or `dryRunProblems`, a `push` onto a list of problems, issues, errors or warnings, a property such as `message`, `summary`, `title`, `description`, `label` or `error`, a variable ending in `message` or `summary`, and a returned sentence of three words or more. Log calls and tagged templates (SQL) are not messages.

Only these count as a record id:

- a name made from a record's noun: `systemId`, `sourceSystemId`, `configurationId`, `resourceIds`, `resourceKey`;
- `.id` of an object named after a record: `incident.id`;
- `id` right after the record's noun in the sentence: `Team channel ${id}`, `Automation ${input.id}`;
- `missingIds` and similar lists in a sentence that names records;
- `${what} ${id} not found`.

Readable slugs (plugin, strategy, tool, collector, step or rule ids) are not record ids and are never flagged. An id behind a plain variable name, or a list of ids under another name (`denied.join(", ")`), is not found by the rule, so keep those out by hand.

**Runtime: the E2E id-leak guard.** Every Playwright test that imports `test` from `@checkstack/test-utils-frontend/playwright` runs an automatic check after the test body. It scans the visible text of each open page, plus `title`, `aria-label` and `placeholder` attributes, for UUIDs and fails the test with the id and the element path. Opt a spec out with `test.use({ idLeakGuard: false })` only when the page under test must show raw ids.

### Showing a missing record

Resolve the name, batched once per list (never one query per row). While names load, show a neutral placeholder. When the record is gone, say so in words, and never fall back to the id:

```tsx
// `names` is a Map<string, string> built from ONE batched query for the list.
const label = namesLoading
  ? "Loading..."
  : (names.get(target.userId) ?? "Unknown person");
```

Use the existing wording: "Unknown system", "Unknown person", "Deleted system" for a record that was removed.

### Showing an identifier on purpose

Some identifiers are the content: a request or trace id to quote in a bug report, an OAuth client id, a plugin id in developer tooling. Render them with `IdText` (or `CopyableValue` when the user will copy the value) from `@checkstack/ui`:

```tsx
import { IdText } from "@checkstack/ui";

<p>Quote this request id when you contact support: <IdText value={requestId} /></p>
```

The id goes in a `value` prop, which the lint rule does not read, and the element carries `data-id-display`, which the E2E guard exempts.

`IdText` takes a `kind`. The default, `"quote"`, is an identifier the user reads or quotes. Use `kind="key"` for a human-readable key that is never a UUID (a storage namespace, an automation catalog id, a flow node id): the E2E guard still flags a UUID inside a `key`, and the lint rule allows it beside a name.

An id is never row content. `<IdText value={x.id} />` (the record's own `id` or `uuid`) standing alone under a name in the same row is flagged as a subtitle, because that is how the satellites list once showed a UUID under every satellite name, and `IdText` is otherwise exempt from both guards:

```tsx
<div>
  <p>{sat.name}</p>
  <p><IdText value={sat.id} /></p>   {/* flagged: an id is not a subtitle */}
</div>
```

Show the id only in a detail view or behind an explicit copy action. A page that lists records also asserts in its E2E spec that the row text holds no UUID (`findUuids`), since the generic scan cannot see inside `IdText`. If neither component fits, disable the rule with a reason: `// eslint-disable-next-line checkstack/no-raw-id-display -- <why this id is shown>`.

## Scaffolded plugins

Every plugin starts from the templates in `core/scripts/src/templates`, so a fault there is copied into every plugin. `scripts/scaffold-templates.guard.test.ts` renders each scaffold (packages, single package, libraries and every plugin family, for this repository and standalone) and holds the result to the same rules: the glossary, the shared sentences, the UI kit, and the error text rules above. It also fails when a contract package exports something the plugin itself does not use. It takes about a second:

```bash
bun run test scripts/scaffold-templates.guard.test.ts
```

When you add a rule for our own screens, add it to this test too.

## Related pages

- [Theming](/checkstack/developer-guide/frontend/theming/) for the design tokens the rules point to.
- [Performance degradation](/checkstack/developer-guide/frontend/performance/) for the Reduce motion guard (`usePerformance().isLowPower`).
