---
"@checkstack/healthcheck-frontend": patch
---

Fix strategy diagrams never rendering: `createDiagramExtensionFactory` now matches the qualified strategy id (`<pluginId>.<strategyId>`, via the new `diagramMatchesStrategy`). The assignment editor's locations and environments pickers use `ResourcePicker`, and the quick-start wizard labels its system picker and announces its problems as an alert.
