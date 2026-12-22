---
"@checkstack/telemetry-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/tracestream-frontend": patch
---

The log, metric and trace stream screens now use the shared UI kit components (Panel, Chip, OptionCard, CodeBlock, CopyButton, FactList, SegmentedControl, ClickableCard, QueryErrorState, FormError, Subheading) instead of hand-built boxes and buttons, and the duplicated danger-zone, linked-systems and important-events pieces of the three stream plugins now live once in `@checkstack/telemetry-frontend` (`StreamDangerZone`, `StreamLinkedSystems`, `StreamImportantEventsTimeline`). Event timestamps render in the display time zone.
