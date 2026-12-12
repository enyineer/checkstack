# @checkstack/eslint-plugin

ESLint rules for Checkstack plugin authors. The plugin ships the
**Porcelain visual rules**: the same checks the Checkstack monorepo runs on its
own frontends, so a third-party plugin looks like the rest of the app.

## Install

```bash
bun add -d @checkstack/eslint-plugin eslint
```

## Use

Register the plugin under the `checkstack` namespace (rule ids then read
`checkstack/<rule>`). The `recommended` flat config turns every rule on as an
error for JS/TS source and skips stories and tests:

```js
// eslint.config.mjs
import checkstack from "@checkstack/eslint-plugin";

export default [
  checkstack.configs.recommended,
];
```

Or configure the rule yourself:

```js
import checkstack from "@checkstack/eslint-plugin";

export default [
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { checkstack },
    rules: {
      "checkstack/porcelain-visual-rules": [
        "error",
        {
          allowedClasses: [],
          allowedShadows: ["shadow-float", "shadow-none"],
          classHelpers: ["cn", "clsx", "cva", "twMerge", "twJoin", "classNames", "tv"],
          guardIdentifiers: ["isLowPower", "reduceMotion", "prefersReducedMotion"],
        },
      ],
    },
  },
];
```

## `checkstack/porcelain-visual-rules`

Flags Tailwind class tokens that break the Porcelain visual language. Each
message names the token to use instead.

| Family | Examples | Use instead |
|---|---|---|
| Gradients | `bg-gradient-to-r`, `bg-linear-*`, `from-*`, `via-*`, `to-*` | a flat token surface: `bg-surface`, `bg-surface-inset` |
| Shadows | `shadow-sm`, `shadow-lg`, `shadow-[...]`, `drop-shadow-*` | a 1px `border border-border`; floating layers use `shadow-float` |
| Blur filters | `backdrop-blur*`, `blur-*` | an opaque surface (`bg-surface`, `bg-popover`) |
| Glow / aurora | any token containing `glow` or `aurora` | `StatusGlyph` / `StatusBadge` and the status tokens |
| Palette colours | `bg-violet-500`, `text-blue-400/50`, `text-white`, `bg-black/40` | status tokens (`text-status-down-text`, `bg-status-up`), `text-link`, `text-ink`, `text-muted-foreground` |
| Arbitrary colours | `bg-[#7c3aed]`, `text-[rgb(...)]` | a token class (values that use `var(--token)` are allowed) |
| Pills / circles | `rounded-full` (any side) | `rounded` / `rounded-md` (4px controls), `rounded-lg` (6px cards) |
| Status stripes | `border-l-2..9`, `border-s-4`, `border-l-[3px]` | a `StatusGlyph` / `StatusBadge` next to the text |
| Infinite animations | `animate-pulse`, `animate-spin`, `animate-ping`, `animate-bounce` | a static indicator, or gate it behind the motion guard |
| Large radii | `rounded-xl`, `rounded-2xl`, `rounded-3xl`, `rounded-t-xl` | `rounded-lg` (6px) at most |
| Tinted primary fills | `bg-primary/10`, `bg-primary/[0.08]` (solid `bg-primary` and `hover:bg-primary/90` stay allowed: that is the ink button) | `bg-hover`, `bg-surface-inset`, or `text-link` for selection |
| Eyebrows | `uppercase` with text of 12px or less or wide tracking; `font-mono` with wide tracking and small text. Allowed: `uppercase font-mono text-xs` without wide tracking (code-like tokens such as log levels) | sentence case, `text-xs font-medium text-muted-foreground` |
| Emoji | any emoji in JSX text or a string literal | a lucide icon, `StatusGlyph` or plain words |
| Hard-coded colours in strings | `"#7c3aed"`, `"rgb(...)"`, `"color: #fff"` in a plain string or SVG prop | a token class or `hsl(var(--token))` |

### Where it looks

- JSX `className` / `class` values: string literals, template literals and
  logical / conditional branches.
- Arguments of class helpers (`cn`, `clsx`, `cva`, `twMerge`, `twJoin`,
  `classNames`, `tv`), including clsx object keys and cva variant values.
- Variables and object properties whose name ends (case-insensitively) in
  `class`, `className(s)`, `classes`, `cls`, `style(s)`, `chip`, `pill`,
  `variant(s)` or `tone(s)`: style maps such as `toneStyles` and constants such
  as `NEUTRAL_CHIP`.
- Any other string literal or template literal whose tokens LOOK like Tailwind
  utilities, whatever the variable is called (`const toolCardShell = "..."`).
  A string counts as a class string when it is not a URL or path and at least
  60% of its (two or more) tokens are utility-shaped (`flex`, `gap-2`,
  `hover:bg-surface`); a single token counts only when it is hyphenated
  (`rounded-xl`). Prose, URLs, ids and plain words such as `blur` never match.
- Emoji and hard-coded colours are checked in every string and in JSX text.
  Token-definition files can opt out of the colour check with the
  `allowHardcodedColors: true` option.

### Escape hatches

- **Avatars** may be round. The rule accepts `rounded-full` on an element whose
  name contains `Avatar`, an element with a `data-avatar` attribute (or
  `data-shape="avatar"`), and inside a function or variable whose name contains
  `avatar`.

  ```tsx
  <span data-avatar className="size-8 rounded-full bg-surface-inset" />
  ```

- **Guarded animations** pass when the class sits behind the motion guard in
  the same expression:

  ```tsx
  <Loader2 className={cn("size-4", !isLowPower && "animate-spin")} />
  ```

  When the guard lives elsewhere (for example the parent unmounts the element
  under `isLowPower`), disable the line and give the reason after `--`:

  ```tsx
  // eslint-disable-next-line checkstack/porcelain-visual-rules -- parent hides the spinner when isLowPower
  <Loader2 className="size-4 animate-spin" />
  ```

- `allowedClasses` and `allowedShadows` accept project-specific exceptions.

## License

Elastic-2.0
