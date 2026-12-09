---
"@checkstack/ui": major
"@checkstack/healthcheck-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/anomaly-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/dependency-frontend": patch
---

Porcelain status primitives and core component restyle.

New components and hooks in `@checkstack/ui`: `StatusGlyph` (one shape per
status: filled square, half-filled square, diamond, hatched square, dashed
outline, two bars; plus `statusGlyphSvg` for non-React targets), the new
`StatusBadge` (glyph + word, no tinted fill), `HeartbeatStrip` (status encoded
as tick height, with `HeartbeatAxis`), `GraduatedScale` and `SloScale` (a flat
graduated ruler), `SystemChip`, `FreshnessIndicator`, `KpiValue`, `CountPill`,
`AppMark` (with `appMarkSvg` / `appMarkDataUri`), `useNow` (one shared ticker
per interval) and `useDocumentStatusIcon` (live favicon and title prefix).

Restyled to Porcelain: `Button` (ink primary, bordered secondary, 32px, 4px
radius, new `destructiveSolid` variant; `destructive` is now outlined),
`Card` (flat, no shadow, compact header/title/content padding), `Badge` (4px
radius, coloured variants are text-only and deprecated), `Tabs` (underline
tabs with a cobalt active underline, new `count` and `align` item fields),
`PageHeader` / `PageLayout` (new `status` and `meta` props), `StatusPill`
(glyph + word), `pillToneStyles` (no tinted fills, borders or stripes;
deprecated), `DetailCard` (flat), `Alert` (flat, status border, no stripe),
`Toast` (one floating surface, no coloured glows), `Dialog` / `Sheet` /
`Popover` / `Tooltip` / `Select` menus (`shadow-float`, ink scrim, no blur),
`Input` / `Textarea` / `Select` (32px, 4px radius, `border-input`),
`ConfirmationModal` (no tinted icon circle; danger confirms with
`destructiveSolid`) and `NotFound` (the app mark, no glow).

BREAKING CHANGES:

- `StatusBadge` has a new API (`{ status, label?, size?, bordered? }`). The
  old icon-chip component (`{ tone, icon, label }`) is gone: it was renamed
  to `StatusIconChip` during the redesign, which was removed again before 1.0.
  Use `StatusGlyph`, `StatusBadge` or `CountPill`.
- Removed `StatusCard`, `MetricTile`, `AnimatedNumber`, `HealthBadge` (use
  `StatusBadge` with `healthStatusToKind`), `RadialGauge` (use `KpiValue` +
  `GraduatedScale` / `SloScale`) and `UptimeRibbon` (use `HeartbeatStrip`).
- `confirmationVariantStyles` no longer has `iconBg` / `confirmClassName`, and
  `confirmButtonVariant("danger")` returns `"destructiveSolid"`.
- `Button` `outline` is now an alias of `secondary`; `Card`, `Badge`, `Tabs`
  and `StatusPill` look different (flat, smaller, no fills).
