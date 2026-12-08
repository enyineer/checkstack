---
"@checkstack/ui": minor
"@checkstack/catalog-frontend": patch
"@checkstack/triage-frontend": patch
---

BREAKING CHANGES: removed the deprecated `StatusIconChip` component (use `StatusBadge`, `StatusGlyph` or `CountPill`) and the deprecated `formatAgo` alias (use `formatCompactAgo`). `SystemRail` and `WallView` now call `formatCompactAgo` directly.

`AccessDenied` drops its tinted destructive card for the flat Porcelain card (4.5:1 text contrast). The Storybook a11y runner waits for animations to finish before measuring and the axe baseline shrank from 57 to 54 stories (colour-contrast entries 20 to 2).
