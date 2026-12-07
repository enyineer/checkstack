---
"@checkstack/ui": major
"@checkstack/frontend": minor
---

Porcelain foundation: new design tokens, Tailwind preset and self-hosted fonts.

- Token values are defined once in `@checkstack/ui`'s `src/tokens/porcelain.ts` (light and dark) and rendered into `themes.css` (`bun run --filter '@checkstack/ui' generate:tokens`; a test fails on drift). A contrast test asserts every text token reaches 4.5:1 and every graphic / input token 3:1 on surface, ground and inset in both themes.
- New token names: `ground`, `surface`, `inset`, `ink`, `ink-contrast`, `muted-ink`, `border`, `border-strong`, `input`, `link` (cobalt), `selection`, `hover`, `status-{up,degraded,down,maintenance,nodata,neutral}` with `-text` and `-foreground` variants, `chart-1..6`, `shadow-float`. Tailwind: `bg-ground`, `bg-inset`, `text-ink`, `text-ink-muted`, `text-link`, `bg-selection`, `border-border-strong`, `text-status-up-text`, `shadow-float`, `text-kpi`, `text-wall`, utilities `.numeric`, `.unit`, `.hatch`, `.focus-ring`.
- New exports: `focusRing`, `porcelainTokens`, `porcelainCssVariables`, `contrastRatio`, and the `@checkstack/ui/tailwind-preset` theme (the frontend preset now re-exports it with its plugins).
- Fonts: Atkinson Hyperlegible Next (UI) and Atkinson Hyperlegible Mono (identifiers, numbers, code - including the Monaco editor) are self-hosted from `@fontsource` (SIL OFL 1.1). The production build preloads only the latin 400 and 700 faces.

BREAKING CHANGES:

- Tokens change globally (there is no opt-in scope). Legacy names stay but are re-pointed: `--primary` is now ink (no longer violet), `--ring` is cobalt, `--accent` stays the neutral hover tint, `--info` / `--status-info` are neutral grey (never blue), `--success` / `--warning` / `--status-ok` / `--status-warn` use the AA text variants, `--surface-2` equals `--surface`.
- The `aurora` colours (`--aurora-1..3`, Tailwind `aurora-*`) and the `.aurora-blob`, `.ambient-grid*`, `.aurora-icon-stroke` and `aurora-float-*` CSS are removed.
- The preset overrides the type scale (`text-sm` 13/18, `text-base` 14/20, `text-2xl`/`text-3xl` 26/32), maps `font-semibold` to 700, clamps radius (`rounded` / `rounded-md` 4px, `rounded-lg` and larger 6px) and removes resting shadows (`shadow-sm`, `shadow`, `shadow-md` render nothing; `shadow-lg` and larger share one floating shadow). Every plugin built with `@checkstack/frontend/tailwind-preset` picks this up.
- Density tokens are re-based on the 4px grid (`--d-row` 40/32px, `--d-card-r` fixed at 6px).
