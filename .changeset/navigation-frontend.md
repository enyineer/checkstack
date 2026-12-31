---
"@checkstack/navigation-frontend": minor
---

New `navigation-frontend` plugin: the Starred / Recent band at the top of the sidebar (docked list and rail flyout, resource items decorated through `NavItemDecoratorSlot`), the star toggle in the breadcrumb row, a headless recorder that records visits to routes declaring `recent`, and a reporter that applies the user's own default environment to the global scope.

State and scale: no new state; everything is read from and written to navigation-backend's Postgres tables through its RPC procedures.
