---
"@checkstack/eslint-plugin": minor
---

New published package `@checkstack/eslint-plugin` with the `checkstack/porcelain-visual-rules` rule, so third-party plugins can run the same Porcelain style check as the Checkstack frontends. The rule flags, in `className` strings, template literals, class-helper arguments (`cn`, `clsx`, `cva`, `twMerge`, ...) and class/style constants: gradients, resting shadows (only `shadow-float` is allowed for floating layers), blur filters, glow and aurora effects, raw Tailwind palette colours and hard-coded hex / rgb colours, `rounded-full` outside avatars, left-border status stripes, and infinite animations that are not behind the `isLowPower` / `reduceMotion` guard. Every message names the design token to use instead. Use it with `checkstack.configs.recommended` in a flat ESLint config.
