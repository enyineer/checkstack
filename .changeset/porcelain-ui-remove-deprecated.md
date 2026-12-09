---
"@checkstack/ui": minor
"@checkstack/catalog-frontend": patch
"@checkstack/triage-frontend": patch
---

Not breaking relative to 0.x: `StatusIconChip` and the `formatAgo` alias were interim additions of this release and are removed again before 1.0 (use `StatusBadge`, `StatusGlyph` or `CountPill`, and `formatCompactAgo`). `SystemRail` and `WallView` now call `formatCompactAgo` directly.

`AccessDenied` drops its tinted destructive card for the flat Porcelain card (4.5:1 text contrast). The Storybook a11y runner waits for animations to finish before measuring and the axe baseline shrank from 57 to 54 stories (colour-contrast entries 20 to 2).
