---
"@checkstack/ui": minor
"@checkstack/dashboards-frontend": minor
"@checkstack/healthcheck-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/frontend": patch
---

Charts follow-up. `@checkstack/ui` gains `MultiSeriesChart` and `SeriesLegend` (any number of series, lines/areas/bars/stacked, threshold lines and bands, hover crosshair with a value-sorted tooltip, drag-to-zoom, one `<path>` per series with M4 decimation of huge series), a ten-hue categorical palette (`--chart-7..10`, `seriesStyle`, dashes past ten series) and `formatShare` (a non-zero share is never "0%"). The dashboard time series panel moves off Recharts onto it: round y ticks and round time ticks, a swatch per legend row and a keyboard-operable legend (buttons with `aria-pressed`, Show all). Health-check distribution tiles show the mini bar when collapsed, use thousands separators and `<0.1%`, and boolean tiles read "Yes · 98% of the time". The SLO trend gets a taller chart and a target label that stays readable over the line. Metrics signals charts format values with the metric unit. A display time zone (local, UTC or a named zone) applies to chart axes, tooltips and the shared date formatters (`useTimeZonePreference`, `TimeZoneBoundary`, `formatChartTimestamp`); the zone is named on every time axis.
