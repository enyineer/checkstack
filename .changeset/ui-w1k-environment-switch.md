---
"@checkstack/frontend-api": major
---

The environment switch in the top bar shows only on a page that asks for it.

BREAKING CHANGES:

- A route shows the environment switch only with `scope: { environment: true }`. Before, every page had it unless it said otherwise. Declare it on a page that reads `useGlobalScope().environmentId`, itself or through a component it renders.
