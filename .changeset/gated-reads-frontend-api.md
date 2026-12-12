---
"@checkstack/frontend-api": major
---

Every read is gated by its procedure and returns a discriminated `GatedRead`, so a component can no longer show its empty state for a read that failed or was refused (a false all-clear). `useGatedQuery` derives its verdict from the contract (user type, access rule, instance access, the same input), never fires for a denied caller, and returns `denied | loading | idle | error | ready`; `data` exists only on `ready`, with a `scope` of `all` or `visible` (filtered to the caller's grants). New helpers: `useGatedCustomQuery`, `useGatedQueries`, `useGatedInfiniteQuery` (with `staleTime` / `keepPrevious`), `readyData`, `mapRead`, `mergeReads`, `staticRead`, `emptyStateTitle`. Extensions declare `reads` / `optionalReads`, and `useSlotExtensions` / `ExtensionSlot` drop a filler the caller cannot read.

BREAKING CHANGES:
- `useQuery` is removed from plugin client procedures and from the package exports. Use `client.<proc>.useGatedQuery(...)` and narrow on `read.state`.
- `useGatedQuery` returns a `GatedRead` instead of a TanStack result (`data`, `isLoading`, `isError`, `error` are gone). Narrow on `state === "ready"` for data and handle `"error"` and `"denied"`.
- `useAllPagesQuery` takes `{ pluginId, name, query: client.<proc>, filters }` instead of `{ procedure, fetchPage }` and returns a `GatedRead`.
