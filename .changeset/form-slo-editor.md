---
"@checkstack/slo-common": minor
"@checkstack/slo-frontend": minor
"@checkstack/slo-backend": minor
---

The SLO editor renders the SLO form from `slo-common`: one form drives the editor, the contract and the GitOps `Slo` kind. The editor shows a sentence summary of the objective, validates inline instead of silently refusing to save, uses duration fields for the time values and asks before discarding unsaved changes. The `SloEditor` component no longer takes a `systems` prop; pass `initialSystemId` to preselect a system.
