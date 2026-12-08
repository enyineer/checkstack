---
"@checkstack/dependency-frontend": patch
---

Porcelain visual sweep for dependencies.

- Status uses the Porcelain status model: `statusPill.logic` now returns `StatusKind` (`ownStatusKind`, `derivedStateStatusKind`, `impactTypeStatusKind`; informational is neutral) and `ImpactBadge` renders a `StatusBadge`. Map nodes show a static `StatusBadge` (no ping halo, no left stripe; "Unhealthy" reads "Down") via the new `nodeStatusKind`.
- Map edges and the impact legend use theme tokens instead of hex / palette colours (informational muted, degraded, down); a selected edge uses the selection (link) colour.
- Neighbour health dots on the system page are `StatusGlyph`s, dependency counts are `CountPill`s, list containers are opaque, and the map controls / minimap use the floating-layer shadow.
