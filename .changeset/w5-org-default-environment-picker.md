---
"@checkstack/catalog-frontend": minor
---

Added an **Organization default environment** picker on Systems > Environments, shown to people who hold the global environment-manage rule (the same rule `catalog.setDefaultEnvironment` requires). The organization default is now reported by a headless shell filler instead of the top-bar picker, so kiosk and wall views, which have no top bar, also start on it.
