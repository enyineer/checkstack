---
"@checkstack/frontend": patch
"@checkstack/frontend-api": patch
---

Runtime-installed plugins now load in the frontend dev server. Every plugin remote takes the code editor from the host, and the host only provided it in a production build, so in `vite serve` each remote failed with "Shared module '@checkstack/ui/code-editor' must be provided by host". In dev the host now registers its editor module at run time before the first remote loads. `FEDERATION_EDITOR_KEY` moves to the browser-safe `@checkstack/frontend-api/federation-shared` entry and is still re-exported from `./federation`.
