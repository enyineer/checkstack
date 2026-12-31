---
"@checkstack/ui": major
---

Charts that never hide data and stay readable for everyone.

- New series palette: nine hues and ink, measured for light, dark and every kind of color blindness. Dashes make 40 series unique, and the line, legend and tooltip always match; bars and slices use the dash as a stripe pattern. "Other" has its own gray `--chart-other`.
- A line breaks only where a gap is much longer than usual, so a metric with one value every five minutes is a line and not loose dots. A single sample is always a visible dot.
- Any number of points draws: ribbons, strips, bars and timelines merge what does not fit (the worst status wins), and an empty chart says "No data".
- Round axis steps per `unit` (bytes, seconds), a gutter that fits the time zone, areas that close at zero, and labels on every threshold line that keep off the data.
- `SeriesLegend` shows whole rows, and "+N more" opens the full list.
- `StackedTimeline` names its highest value and follows the display time zone.
- `TraceWaterfall` gives every service of a trace its own color, marks failed steps with a glyph, keeps step names readable on a phone and shows fewer time labels there.
- Stronger loading blocks (`--skeleton`), quiet status ticks with at least 3:1 (`--status-up-quiet`, `--status-paused-quiet`), long `StatTile` values wrap, and `DateTimeText` has a `datetime-ms` mode.

BREAKING CHANGES:
- `StackedTimeline` needs `unit`, the singular noun of what it counts (`unit="run"`).
- `TraceWaterfall` takes `maxHeightClassName` instead of `heightClassName`.
- The "Other" slice of `DistributionBar` is labeled `Other (N)`.
- `--chart-1` to `--chart-10` have new colors. Use `seriesStyle({ index })` and pass on its `dash`.
- `serviceColorIndex` and `SERVICE_PALETTE_SIZE` are removed. Use `serviceStyles({ spans })`.
