---
"@checkstack/ai-backend": patch
---

Regenerate the bundled docs index so the assistant's docs search covers the new dashboards concept page (global dashboards, the home dashboard and who can view a dashboard), the developer guide for contributing dashboard data sources, visualizations and widgets, and the `DashboardSlot` widget metadata and `HomePageSlot` on the extension points page. It also covers dashboard layout and sizing (widget height modes, section headers, dividers) and making widgets responsive with container queries.

It also covers building dashboards with the AI assistant, data source specs and the `dashboardBuildingBlocksExtensionPoint`, and making every UI surface usable by AI agents.

It also covers letting agents check a dashboard in a browser (`dashboards.inspect` and sign-in links that return to the dashboard).
