---
title: "Theming system"
description: "Porcelain: the single token source, the Tailwind preset, fonts, density, light and dark mode, and the visual rules every Checkstack surface follows."
---

Checkstack's look is called **Porcelain**: a calm, flat, high-contrast system built for reading operational state quickly. Every color, radius and type size comes from one token source, is applied globally in light and dark mode, and reaches components through a shared Tailwind preset. This page covers where the tokens live, how to use them, and the visual rules a new surface has to follow.

## Architecture overview

The theming system has four layers, each generated from or pointing at the one before it:

1. **Token source** - [`core/ui/src/tokens/porcelain.ts`](https://github.com/enyineer/checkstack/blob/main/core/ui/src/tokens/porcelain.ts) defines the light and dark palettes as hex values (`porcelainTokens`).
2. **CSS variables** - [`core/ui/src/themes.css`](https://github.com/enyineer/checkstack/blob/main/core/ui/src/themes.css) carries a generated region (between `BEGIN GENERATED PORCELAIN TOKENS` and `END GENERATED PORCELAIN TOKENS`) with every token as a shadcn-style HSL triple under `:root` and `.dark`.
3. **Tailwind preset** - [`core/ui/tailwind-preset.js`](https://github.com/enyineer/checkstack/blob/main/core/ui/tailwind-preset.js) maps the variables to utility classes (`bg-card`, `text-status-down-text`, `border-input`, ...). The app (`core/frontend/tailwind-preset.js`) and Storybook both spread it.
4. **Components** - `@checkstack/ui` components consume the utilities, so a token change reaches every surface.

There is no per-surface theme scope and no user-facing "old look" toggle: Porcelain applies everywhere.

## Changing a token

Edit `porcelain.ts`, then regenerate the CSS region:

```bash
bun run --filter '@checkstack/ui' generate:tokens
```

Never hand-edit the generated region. A unit test (`porcelain.test.ts`) fails when `themes.css` drifts from the token source, and contrast tests (`porcelain.contrast.test.ts` on the palette, `themes.contrast.test.ts` on the shipped CSS variables, including every status text token and `border-strong` on `background`, `card`, `surface` and `surface-inset`) fail when a pair drops below WCAG AA: text tokens need 4.5:1 and graphic or input tokens need 3:1 on surface, ground and inset, in both themes.

Literal colors that cannot read CSS variables (the boot splash in `index.html`, `public/favicon.svg`, the live favicon) import `porcelainTokens` or are pinned to it by a test.

## Token reference

Values are listed as light / dark.

### Surfaces and text

| Token | Utility | Use |
|---|---|---|
| `--ground` | `bg-ground`, `bg-background` | The page behind everything. |
| `--surface` | `bg-card`, `bg-surface`, `bg-popover` | Cards, dialogs, menus, inputs. Opaque. |
| `--inset` | `bg-inset`, `bg-muted` | Recessed wells, neutral badges, code. |
| `--ink` | `text-foreground`, `bg-primary` | Body text and the one filled button. |
| `--muted-ink` | `text-muted-foreground` | Secondary text, units, axis labels. |
| `--ink-contrast` | `text-primary-foreground` | Text on an ink fill. |

### Lines and interaction

| Token | Utility | Use |
|---|---|---|
| `--border` | `border-border` | Card and row hairlines. |
| `--border-strong` | `border-border-strong` | Secondary buttons, scale rules (3:1 on every surface). |
| `--input` | `border-input` | Form control boundaries (3:1). |
| `--link` | `text-link`, `ring-ring` | Links, focus rings and selection only. |
| `--selection` | `bg-selection` | Selected rows and tree nodes. |
| `--hover` | `bg-hover` | Hover fill for rows, ghost buttons and menu items. |

### Status

Each status has a graphic token (glyph, tick or bar fill, 3:1) and a `-text` variant for words (4.5:1). Use the `-text` variant for any text.

| Status | Graphic | Text |
|---|---|---|
| up | `bg-status-up` | `text-status-up-text` |
| degraded | `bg-status-degraded` | `text-status-degraded-text` |
| down | `bg-status-down` | `text-status-down-text` |
| maintenance | `bg-status-maintenance` (or `.hatch`) | `text-status-maintenance-text` |
| no data | `bg-status-nodata` | `text-status-nodata-text` |

The legacy names (`--status-ok`, `--status-warn`, `--success`, `--warning`, `--destructive`, `--info`, `--accent`, `--muted`, `--surface-inset`, `--grid-line`) still resolve, remapped onto Porcelain values. `--primary` is ink, `--accent` is the neutral inset (not a brand color) and `--info` is muted. New code uses the Porcelain names.

### Charts

`--chart-1` to `--chart-10` are the categorical series colors: nine hues and ink, each at least 3:1 on surface, no violet and no status color. `--chart-other` is the gray of a summed "Other" series and is always dashed or striped. Assign them with `seriesStyle({ index })` from `@checkstack/ui` rather than picking slots by hand: it orders them so that neighbors differ for normal vision and for every kind of color blindness, and adds a dash where hues get close. `chart-palette.test.ts` measures every pair.

### Quiet marks and loading blocks

| Token | Class | Use |
|---|---|---|
| `--status-up-quiet` | `bg-status-up-quiet` | The "up" ticks of a `HeartbeatStrip`: calm, but at least 3:1. |
| `--status-paused-quiet` | `bg-status-paused-quiet` | The same for paused ticks. |
| `--skeleton` | `bg-skeleton` | Loading blocks, at least 1.3:1 on every surface. |

Do not lower the opacity of a status color to make it calmer, because that lowers its contrast too.

## Typography

Fonts are self-hosted from `@fontsource/atkinson-hyperlegible-next` (UI) and `@fontsource/atkinson-hyperlegible-mono` (numbers, identifiers, code and the Monaco editor). `core/ui/src/fonts.css` loads weights 400, 500 and 700; the production build preloads only 400 and 700.

| Utility | Size / line height | Use |
|---|---|---|
| `text-xs` | 12 / 16 | Meta, chips, axis labels. |
| `text-sm` | 13 / 18 | Controls, table cells, card titles. |
| `text-base` | 14 / 20 | Body. |
| `text-lg` | 16 / 22 | Dialog titles. |
| `text-xl` | 20 / 26 | Card KPIs. |
| `text-2xl` | 26 / 32 | Page titles. |
| `text-kpi` | 40 / 44 | Hero numbers (`KpiValue`). |
| `text-wall` | 64 / 68 | Wall displays. |

Atkinson has no 600 face, so `font-semibold` maps to 700. Headings are sentence case; avoid `uppercase` eyebrows. Numbers use `font-mono` plus the `.numeric` utility (tabular, slashed zero), and units use `.unit` (0.6em, muted).

A short value with a space in it ("9 s", "04:21 PM") set in `font-mono` gets a full-cell gap, because a monospace face gives every space one cell and usually has no thin-space glyph. Render such values with `TightText` from `@checkstack/ui`: it sets each gap as a thin space in the proportional font, and the text still copies and reads as the value.

```tsx
import { formatDuration } from "@checkstack/common";
import { TightText } from "@checkstack/ui";

<TightText className="numeric font-mono font-bold" text={formatDuration({ ms, style: "words" })} />
```

## Radius, borders and density

- Radius: controls 4px (`rounded`, `rounded-md`), cards and floating layers 6px (`rounded-lg` and up), status glyphs and count pills 0.
- Borders, not shadows: `shadow-sm`, `shadow` and `shadow-md` render nothing. Only floating layers (menus, popovers, dialogs, sheets, toasts) use `shadow-float` (also reached by `shadow-lg`, `shadow-xl`, `shadow-2xl`).
- Density: `--d-*` variables on a 4px grid (`--d-row`, `--d-pad`, `--d-gap`, `--d-spark-h`) default to comfortable values; `.density-compact` overrides them. Use them for row heights and paddings that should follow the user's density.

## Dark mode

`ThemeProvider` applies `.light` or `.dark` to the document root; every token flips with it. A user picks one of three modes, persisted to `localStorage` and, when signed in, to the backend:

| Mode | Stored value | Applied class |
|---|---|---|
| Light | `light` | `.light` |
| Dark | `dark` | `.dark` |
| Auto | `system` | follows `prefers-color-scheme` |

```ts
import { resolveTheme, useTheme } from "@checkstack/ui";

resolveTheme({ theme: "system", systemPrefersDark: true }); // "dark"

const { theme, resolvedTheme, setTheme } = useTheme();
```

> [!IMPORTANT]
> A control that writes the theme must be able to write `system` too. A binary switch can only store `light` or `dark` and silently destroys a user's Auto preference.

## Foundations in Storybook

The **Foundations** page in the `@checkstack/ui` Storybook shows the tokens as live swatches in both themes: surfaces, ink and text, borders, status colors, the type scale, radii, spacing and the focus ring. Check it before adding a new color or size.

## Accessibility checks in Storybook

`bun run storybook:test` (in `core/ui`) runs axe on every story in both themes, and any violation fails. The runner waits for running animations and transitions to finish before it measures, so a color that is only wrong mid-fade is not reported. The Porcelain text tokens already meet 4.5:1 on every surface, so a contrast failure usually means a component uses a graphic status token for words (use the `-text` variant) or paints a tinted background. There is no baseline and no per-story opt-out: fix the component instead.

## Tabs as links

A `TabItem` with an `href` renders as `<a role="tab">`, so the tab can be deep-linked and opened in a new tab. A plain left click still calls `onTabChange` (navigation is suppressed so you can route client-side); modified clicks go to the browser. Arrow keys, Home and End keep working.

```tsx
<Tabs
  items={[
    { id: "overview", label: "Overview", href: "/systems/42" },
    { id: "checks", label: "Checks", href: "/systems/42/checks", count: { problems: 1, total: 4 } },
  ]}
  activeTab={active}
  onTabChange={(id) => navigate(hrefFor(id))}
/>
```

## Relative time

Use `formatRelativeTime` from `@checkstack/ui` for every "x ago" and "in x". It is the only one: `scripts/ago-formatters.test.ts` fails on a second formatter.

```ts
import { formatRelativeTime } from "@checkstack/ui";

formatRelativeTime(run.startedAt); // "5 min ago": tables, rows, labels
formatRelativeTime(run.startedAt, { style: "long" }); // "5 minutes ago": sentences
formatRelativeTime(updatedAt, { now }); // with the time of a shared `useNow` clock
```

It never counts seconds: below one minute it says "just now". So nothing on a page has to re-render each second, except a countdown.

## Durations

Every duration in the app, in notifications and in AI summaries goes through ONE formatter, `formatDuration` from `@checkstack/common`, so the same duration reads the same everywhere. Pick a style, never write a local copy (`scripts/duration-formatters.test.ts` fails on one):

```ts
import { formatDuration } from "@checkstack/common";

formatDuration({ ms: 90_000 }); // "1 min 30 s" (words: sentences, hints, AI text)
formatDuration({ ms: 90_000, style: "compact" }); // "1 min 30 s" (tables, badges, chips)
formatDuration({ ms: 1_449, style: "compact", fractional: true }); // "1.4 s" (latencies, run times)
formatDuration({ ms: 45_000, style: "compact", smallest: "min" }); // "<1 min" (windows)
formatDuration({ ms: 5_400_000, style: "compact", maxParts: 1 }); // "1 h"
```

A domain wrapper (for example `formatWindowDuration`) may add a domain rule such as "no chip for zero", but it delegates to `formatDuration`.

## Measured values

A backend that stores a value for a page (a fact of a problem, for example) stores it with its type, not as finished text. Then a time follows the viewer's clock and a number gets its separators and its unit in one way:

```ts
import { measuredValueText, type MeasuredValue } from "@checkstack/common";
import { formatMeasuredValue } from "@checkstack/ui";

const waiting: MeasuredValue = { type: "number", value: 1240, unit: "jobs" };
const lastSeen: MeasuredValue = { type: "time", at: "2026-12-21T14:44:47Z" };

formatMeasuredValue({ value: lastSeen }); // on a page: "Dec 21, 2:44 PM", the viewer's clock
measuredValueText({ value: lastSeen }); // in a message: "Dec 21, 2026, 2:44 PM UTC"
measuredValueText({ value: waiting }); // "1,240 jobs"
```

Both take a plain string too and return it unchanged, so text that was stored earlier still shows.

## Words

One thing has one name on every page. `GLOSSARY` in `@checkstack/common` lists the word to use and the words not to write, and `scripts/ui-glossary.test.ts` reads every label, title, help text, message, AI tool title and user guide heading. Ids, API fields and stored values keep their names; only what people read is checked.

Two sentences that repeat in every form come from a helper:

```ts
import { loadErrorText, requiredMessage } from "@checkstack/common";

requiredMessage({ field: "name" }); // "Enter a name."
requiredMessage({ field: "system", verb: "choose" }); // "Choose a system."
loadErrorText({ thing: "the jobs" }); // "Could not load the jobs."
```

## Visual rules

Every new surface follows these rules. Reviewers check them; most cannot be linted.

- **One filled ink button per view.** `<Button>` (primary) is the main action. Everything else is `variant="secondary"` (bordered) or `variant="ghost"`. `destructive` is an outlined red button; the filled `destructiveSolid` belongs only inside a confirmation dialog.
- **Cobalt only for links, focus and selection.** Never color a heading, icon or button cobalt for emphasis. Every interactive primitive (buttons, inputs, tabs, toggles, menu items, links, clickable rows) uses the shared `focusRing` from `@checkstack/ui`; use it for custom focusable elements too, and never re-spell the ring classes.
- **Status is shape plus word.** Use `StatusGlyph` / `StatusBadge` (see [Status model and glyphs](/checkstack/developer-guide/frontend/status-model/)). No tinted status backgrounds, no colored left stripes, no status by hue alone.
- **Opaque surfaces.** Every bordered box carries its own background (`bg-card`, `bg-surface`, `bg-inset`); see the opaque-surfaces code-style rule.
- **No gradients, glow, blur, aurora or violet.** Overlay scrims are `bg-ink/40` without `backdrop-blur`; a dialog on top of another one adds one lighter veil, so the upper one stands out.
- **Flat cards.** `<Card>` and `detailCardSurface` are a 1px border on the surface color, 6px radius, no shadow.

```tsx
import { Button, Card, CardContent, CardHeader, CardTitle, StatusBadge } from "@checkstack/ui";

export function PaymentsCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Payments API</CardTitle>
      </CardHeader>
      <CardContent className="flex items-center justify-between">
        <StatusBadge status="degraded" />
        <Button variant="secondary">View checks</Button>
      </CardContent>
    </Card>
  );
}
```

## Mark and favicon

The Checkstack mark is an ink square with a check notched out (`AppMark` in `@checkstack/ui`). The app header shows it next to the ink wordmark, and `core/frontend/public/favicon.svg` is the same mark (flipping to light ink in dark mode).

The favicon is live. The app shell mounts the headless `AppStatusSlot` (from `@checkstack/frontend-api`) once; domain plugins fill it with a component that reports the worst status the user can see, and the shell combines the reports with `worstStatus` and calls `useDocumentStatusIcon`. A degraded, down or maintenance status adds that glyph to the mark's corner and prefixes the tab title (`Systems down · `). Every page built on `PageLayout` also names the tab after itself (`Secrets · Checkstack`) through `usePageTitle`; the status prefix and the page name are composed in one place (`@checkstack/ui` `composeDocumentTitle`), so neither overwrites the other. No data, paused and up show the plain mark. The triage plugin reports the worst status on the user's Home (`triage.getIssueCount().worstStatus` in their chosen scope, snoozed systems excluded), so the tab icon matches Home and covers every issue source, not only health checks. Public status pages without a custom logo show their overall status the same way.

```tsx
import { useDocumentStatusIcon } from "@checkstack/ui";

function MyFavicon({ status }: { status: StatusKind | undefined }) {
  useDocumentStatusIcon({ status, titlePrefix: status === "down" ? "Systems down · " : undefined });
  return null;
}
```

## Performance

Porcelain removes the aurora layer, glass blur and glow, so most surfaces have nothing to degrade. Remaining motion (spinners, dialog transitions, chart animation) must still be gated on `usePerformance().isLowPower`; see [Performance degradation](/checkstack/developer-guide/frontend/performance/).

## Interface preferences: density, time zone and reduce motion

Layout density, the display time zone and "Reduce motion" are per-user interface preferences served
by the theme plugin alongside the theme:

```ts
// @checkstack/theme-common
getUiPreferences(): { density: "comfortable" | "compact"; reduceMotion: boolean; timeZone: string; saved: boolean }
setUiPreferences(input: Partial<{ density: "comfortable" | "compact"; reduceMotion: boolean; timeZone: string }>)
```

Both are stored per user in Postgres (`user_theme_preference`), so every pod
and every device returns the same answer. In the browser:

- `DensityProvider` (`useDensity()`) and `PerformanceProvider`
  (`usePerformance()`) hold the current values and cache them in
  localStorage (`checkstack-ui-density`, `checkstack-low-power`) so the first
  paint has no flash. The cache is never the source of truth for a signed-in
  user.
- `theme-frontend`'s headless `UiPreferencesSynchronizer` loads the server
  values once per sign-in and applies them. On the first load after the
  preferences moved to the server it imports this browser's cached values
  once, so existing choices carry over.
- Change a preference with the `useUiPreferences()` hook from
  `@checkstack/theme-frontend`. It applies the change locally at once and saves
  it to the server for signed-in users (anonymous visitors keep the cached
  value only).

```tsx
import { useUiPreferences } from "@checkstack/theme-frontend";

const { density, reduceMotion, timeZone, setDensity, setReduceMotion, setTimeZone } = useUiPreferences();
```

`timeZone` is `"local"` (the browser's zone, the default), `"utc"` or an IANA zone name such as `"Europe/Berlin"`. It lives in a small store in `@checkstack/ui` (`getTimeZonePreference`, `setTimeZonePreference`, `useTimeZonePreference`, cached in localStorage as `checkstack-ui-time-zone`) that the synchronizer fills from the server; `TimeZoneBoundary` in the app shell remounts the content when it changes so every timestamp re-renders in the new zone.

`usePerformance().isLowPower` is true when `reduceMotion` is on OR the
operating system reports `prefers-reduced-motion: reduce`. See
[Performance degradation](/checkstack/developer-guide/frontend/performance/).
