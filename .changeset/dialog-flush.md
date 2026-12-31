---
"@checkstack/ui": minor
"@checkstack/automation-frontend": patch
"@checkstack/command-frontend": patch
"@checkstack/dashboards-frontend": patch
---

`DialogContent` gains `flush` for edge-to-edge dialogs. It drops the padding and the body's focus-ring gutter, which previously hung outside a `p-0` dialog. The automation Add trigger / Add step dialog no longer resizes when a long event description is highlighted (the list and the detail pane each scroll inside a fixed-height row) and no longer scrolls sideways. The command palette and the dashboard panel editor no longer clip 8px off each side of their content.
