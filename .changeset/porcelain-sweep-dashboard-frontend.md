---
"@checkstack/dashboard-frontend": patch
---

Porcelain visual sweep: the fleet-health header, all-clear hero and problem-system cards are flat cards (no gradient, glow, shadow or left accent stripe). Status shows as glyph + word (`StatusBadge` / `StatusGlyph`): critical -> down, degraded -> degraded, watch -> neutral. `problemToneStyles` now maps a signal tone to a `StatusKind` and label, in step with catalog's `signalStatusKind`.
