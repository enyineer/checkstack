---
"@checkstack/ui": major
---

The props of `Dialog`, `Sheet`, `Popover`, `Select`, `Accordion` and `Toast` and the icon props are Checkstack's own types, so a new major of the headless library behind them does not break a plugin.

BREAKING CHANGES:

- Dialog, Sheet, Popover, Select and Accordion parts take `DialogProps`, `PopoverProps`, `SelectProps` and the other prop types exported from `@checkstack/ui`. A prop that only the library behind them knows no longer compiles.
- `buttonVariants` is a plain function that returns the class names; `ButtonProps` no longer extends the variant types of `class-variance-authority`.
- `loadAjv()` resolves to nothing; call `getAjv()` after it.
