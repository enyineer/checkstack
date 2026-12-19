---
"@checkstack/ui": major
---

`QueryBoundary` renders a `GatedRead`: loading, then nothing for a denied read (or the `denied` slot), then the error state with retry, then idle, missing, empty (worded by the read's scope: "No X you can see" when filtered) and data. `ListEmptyState` takes a `scope`. `useEditorForm` seeds only from a ready, non-placeholder read and reports a failed or denied loader as an error (`isError`, new `isDenied`), so an editor never opens on its defaults over real settings.

BREAKING CHANGES:
- `QueryBoundary`'s `query` / `queries` take a `GatedRead` (from `useGatedQuery`), not a TanStack query result. Its `empty` may be a node, a preset or `({ scope }) => node`.
- `useEditorForm`'s `useLoader` returns a `GatedRead` (pass `client.<proc>.useGatedQuery(input, options)`); `EditorLoaderResult` is now `GatedRead`.
