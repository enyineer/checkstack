---
"@checkstack/ui": minor
"@checkstack/ai-frontend": patch
"@checkstack/ai-backend": patch
---

Finish the Porcelain restyle of the UI primitives.

- Table, DataTable, Accordion, IDELayout, EmptyState, Skeleton, Stepper and the status update timeline use flat token surfaces, 1px borders, `bg-hover` / `bg-selection`, and square 4px step indicators. Clickable `DataTable` rows are now keyboard reachable (Enter).
- `StatTile` renders its value through `KpiValue`; a tone now adds a status glyph next to the coloured number.
- Every interactive primitive (Button, Badge, Input, Textarea, Select, Toggle, SegmentedControl, Slider, Tabs, Tooltip, Dialog and Sheet close buttons, menus, links, clickable rows) uses the shared `focusRing`.
- `TabItem.href` renders a tab as a link (`<a role="tab">`) with the same keyboard and ARIA behaviour.
- New `formatCompactAgo` in the shared formatting module; `FreshnessIndicator` uses it. `formatAgo` stays as a deprecated alias.
- New Storybook "Foundations" page showing the design tokens.
- The AI tool card shell is flat (no gradient or shadow).
- Docs index regenerated for the theming page.
