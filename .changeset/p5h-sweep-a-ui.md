---
"@checkstack/ui": patch
---

Porcelain visual sweep of the shared primitives: popovers use the one floating shadow (`shadow-float`), resting surfaces lose their shadows, and pills become 4px boxes. `ChartCard` / `chartCardChromeClass` render a flat card (no gradient, no layered shadow; the `isLowPower` option is kept but no longer changes the result). `TerminalFeed` becomes a theme-aware inset well with status-token symbols (info is neutral) instead of the hard-coded dark window. `LoadingSpinner` and the `SubscribeButton` loading state use the open-ring spinner icon, the IDE tree's validation dot is a `StatusGlyph`, the selected IDE tree node uses the selection tint instead of a left stripe, Markdown blockquotes use a 1px rule, `Toggle` and `Slider` use square-cornered tracks and thumbs, and the user menu marks its avatar with `data-avatar`. No prop or export changes.
