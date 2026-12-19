---
"@checkstack/ui": major
---

Remove dead UI components, helpers and density tokens, drop the `outline` alias of `Button`, and give every exported component a typechecked story. Add `useLocalResourceSource`, `searchLocalResources` and `resolveLocalResources`, so a `ResourcePicker` can pick from a short list the caller already holds.

BREAKING CHANGES:
- `AccessGate` is removed. Gate with `useGatedMutation`, `accessApi.useProcedureAccess` or `PageLayout`'s `allowed` prop.
- `CommandPalette`, `SEARCH_TRIGGER_PLACEHOLDER`, `SEARCH_SHORTCUT_KEY` and `isMacPlatform` are removed. Use `SearchShortcutHint` and `SEARCH_TRIGGER_LABEL`.
- `EditableText`, `NavItem`, `PaginatedList`, `Slider`, `SubscribeButton`, `TemplateInput`, `TemplateInputToggle`, `RequestWaterfall` and `SkeletonTableRows` (and their props types) are removed. No product code used them.
- `SystemMultiSelect` is removed. Use `ScopedResourcePicker` from `@checkstack/auth-frontend` for resources on the server, or `ResourcePicker` with `useLocalResourceSource` for a list you already hold.
- `SelectScrollUpButton` and `SelectScrollDownButton` are no longer exported. `SelectContent` renders them.
- `layoutWaterfall`, `summarizeRibbon`, `semicircleGauge`, `clampFraction`, `filterRows`, `tightenSpaces`, `isNavRouteActive` and the `WaterfallPhase`, `LaidOutPhase`, `WaterfallLayout`, `RibbonSummary` and `GaugeArc` types are removed.
- `Button` no longer accepts `variant="outline"`. Use `variant="secondary"`.
- The density tokens `--d-control-h`, `--d-nav-row`, `--d-num`, `--d-title`, `--d-chip` and `--d-card-r` are removed. Use `rounded-lg` instead of `rounded-[var(--d-card-r)]`.
