---
title: "UI guards"
description: "The CI guards that keep the Checkstack UI consistent: Porcelain style lint and budget, story coverage, Storybook render and a11y checks, docs UI paths."
---

The Porcelain redesign comes with a set of automated guards so the UI stays flat, token-based, documented in Storybook, accessible, and correctly described in the docs. Each guard is a root script that CI runs on every pull request. This page explains what each one checks, how to run it locally, and how to fix a failure.

| Guard | Command | CI job |
|---|---|---|
| Porcelain visual rules | `bun run lint` (rule `checkstack/porcelain-visual-rules`) | Lint |
| Style budget | `bun run check:style-budget` | Lint |
| Story coverage | `bun run check:story-coverage` | Typecheck |
| Storybook render and accessibility | `bun run storybook:test` in `core/ui` | Storybook |
| Docs UI locations | `bun run check:docs-ui-paths` | Typecheck |

## Porcelain visual rules

The ESLint rule `checkstack/porcelain-visual-rules` flags Tailwind classes that break the Porcelain visual language. It ships in the published package [`@checkstack/eslint-plugin`](https://github.com/enyineer/checkstack/tree/main/core/eslint-plugin), so third-party plugins run the same check. Every message names the token to use instead.

| Family | Flagged | Use instead |
|---|---|---|
| Gradients | `bg-gradient-*`, `bg-linear-*`, `from-*`, `via-*`, `to-*` | a flat surface: `bg-surface`, `bg-surface-inset` |
| Shadows | `shadow-sm` ... `shadow-2xl`, `shadow-[...]`, `drop-shadow-*` | a 1px `border border-border`; floating layers use `shadow-float` |
| Blur filters | `backdrop-blur*`, `blur-*` | an opaque surface (`bg-surface`, `bg-popover`) |
| Glow, aurora | any class containing `glow` or `aurora` | `StatusGlyph`, `StatusBadge` and the status tokens |
| Palette colours | `bg-violet-500`, `text-blue-400/50`, `text-white` | status tokens, `text-link`, `text-ink`, `text-muted-foreground` |
| Hard-coded colours | `bg-[#7c3aed]`, `text-[rgb(...)]` | a token class (values using `var(--token)` pass) |
| Pills and circles | `rounded-full` | `rounded` / `rounded-md` (controls), `rounded-lg` (cards) |
| Status stripes | `border-l-2` ... `border-l-9`, `border-s-*`, `border-l-[3px]` | a `StatusGlyph` or `StatusBadge` next to the text |
| Infinite animations | `animate-pulse`, `animate-spin`, `animate-ping`, `animate-bounce` | a static indicator, or the motion guard |

The rule reads JSX `className` values, the arguments of `cn`, `clsx`, `cva`, `twMerge`, `twJoin`, `classNames` and `tv`, and the initialisers of variables and properties named like class containers (`*Class`, `*ClassName`, `*Classes`, `*Styles`, `*Chip`, `*Pill`, `*Variants`, `*Tone`).

Two escape hatches exist:

- **Avatars** may be round. Put `rounded-full` on an element whose name contains `Avatar`, on an element with a `data-avatar` attribute, or inside a function or variable whose name contains `avatar`.
- **Animations** pass when the class sits behind the motion guard in the same expression. When the guard lives elsewhere, disable the line with a reason after `--`:

```tsx
<Loader2 className={cn("size-4", !isLowPower && "animate-spin")} />

// eslint-disable-next-line checkstack/porcelain-visual-rules -- the parent unmounts this spinner when isLowPower
<Loader2 className="size-4 animate-spin" />
```

In the monorepo the rule runs at `warn` on `core/*-frontend/src`, `plugins/*-frontend/src` and `core/ui/src` (stories are excluded) while the repo-wide sweep removes the backlog. The style budget below is the CI gate meanwhile. Once every package reaches zero, the rule becomes `error` and the budget is removed.

To use the rule in a third-party plugin:

```js
// eslint.config.mjs
import checkstack from "@checkstack/eslint-plugin";

export default [checkstack.configs.recommended];
```

## Style budget

`bun run check:style-budget` counts `checkstack/porcelain-visual-rules` violations per workspace package and compares them with the ceilings in `scripts/style-budget.json`. The budget ratchets:

- The check fails when a package's count rises above its ceiling, or when a package without a ceiling gains violations. Fix the new violations; `bunx eslint <path>` lists them with the token to use instead.
- When a count drops, the check prints a "can lower" hint. Lower the ceilings in the same pull request:

```bash
bun run check:style-budget --update
```

`--update` refuses to raise a ceiling. Raising one needs `--allow-increase` and a reviewer who agrees.

## Story coverage

`bun run check:story-coverage` requires every exported React component under `core/ui/src/components` to be imported by a story in `core/ui/stories/`, or to be named after a story file (`Card.stories.tsx` covers `Card`). Components that intentionally have no story of their own (internal parts such as `DialogOverlay`, providers mounted by the Storybook preview) are listed with a reason in `core/ui/story-coverage-allowlist.json`.

The check also fails on stale allowlist entries, so the list only shrinks. For a new component, write the story instead of adding an entry:

```tsx
// core/ui/stories/StatusGlyph.stories.tsx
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
- axe-core checks `#storybook-root` against WCAG 2.x A and AA. A violation fails unless the story and rule are listed in `core/ui/.storybook/a11y-baseline.json`, the violations that existed when the guard was introduced. The baseline only shrinks: a listed story that became clean fails until you remove its entry.
- A story that fails is checked once more with a longer settle time before it counts, because async content (Monaco, virtualised lists) can make single axe runs differ.

Run it locally from `core/ui`:

```bash
bun run playwright:install          # once, at the repo root
bun run storybook:build
bun run storybook:test
bun run storybook:test -- --filter=components-display-card --themes=light
```

The preview sets `parameters.a11y.test` to `"error"` for every story. A story that intentionally shows an inaccessible state may opt out with a comment:

```ts
export const BrokenMarkup: Story = {
  // Demonstrates the sanitiser stripping an <img> without alt text.
  parameters: { a11y: { test: "todo" } },
};
```

`"todo"` reports without failing; `"off"` skips the axe check. The same parameter drives the a11y panel in Storybook. Regenerate the baseline only in a reviewed pull request: `bun run storybook:test -- --update-baseline`.

## Docs UI locations

`bun run check:docs-ui-paths` scans `docs/src/content/docs/**` for the places where the docs say where something is in the app:

- **App paths**: inline code such as `` `/incident/config` `` and app URLs such as `http://localhost:3000/catalog/system/<id>`. A path whose first segment is an app mount is matched against the route patterns; `:param`, `<param>`, `{param}` and a trailing `...` match any value. Paths under other prefixes (`/api`, `/rest`, `/proc`) are not app pages and are ignored.
- **Breadcrumbs**: bold sequences such as `**Settings > Integrations**`. They are listed now and validated once the IA tree provides a label source.

Route patterns come from the `createRoutes(...)` declarations in `core/*-common/src/routes.ts` and `plugins/*-common/src/routes.ts` (including an IA `mount` override), plus `scripts/docs-ui-paths.extra-routes.json` for the few app routes declared elsewhere, such as the public `/status/:slug` page. CI runs the check with `--strict`, so a docs path that matches no route fails:

```bash
bun run check:docs-ui-paths            # report only
bun run check:docs-ui-paths --strict   # fail on unknown locations (CI)
```

When you move or rename a page, update the docs that name its path in the same pull request.

## Related pages

- [Theming](/checkstack/developer-guide/frontend/theming/) for the design tokens the rules point to.
- [Performance degradation](/checkstack/developer-guide/frontend/performance/) for the `isLowPower` motion guard.
