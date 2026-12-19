---
"@checkstack/dashboards-frontend": patch
"@checkstack/dashboards-common": patch
"@checkstack/dashboards-backend": patch
"@checkstack/ai-backend": patch
---

Porcelain visual sweep for dashboards.

- Threshold colours render on the status scale: `ok` = up, `warn` = degraded, `down` = down, `info` = neutral, `primary` = ink, `muted` = muted ink. The editor labels them Up / Degraded / Down / Neutral / Ink / Muted. Stored values are unchanged.
- Bar gauge display mode `gradient` (stored value kept) now renders **Segmented**: one flat segment per threshold band the value crosses, no blended gradient.
- Values written in a threshold colour use the AA-safe `-text` status tokens; Stat background mode uses the matching on-fill foreground token instead of white.
- Status and table status cells render with `StatusBadge` (glyph + word, via `dashboardStatusToKind`); the status tile's left stripe is gone. Log rows show a status glyph for error / warn levels instead of a coloured bar.
- Dashboard cards and panels are flat (no shadow); the chart tooltip uses the floating-layer shadow, and the drag-to-zoom selection uses the selection (link) colour.
- AI parity: the `building-dashboards` guidance, `dashboards.getBuildingBlocks` (new `thresholds` entry) and the threshold / bar gauge option schema descriptions describe thresholds as up / degraded / down / neutral and the bar gauge as segmented.
- Docs: the system dashboards page describes the status threshold colours and segmented bar gauges; the AI docs index is regenerated.
