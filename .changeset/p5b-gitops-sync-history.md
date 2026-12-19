---
"@checkstack/gitops-common": minor
"@checkstack/gitops-backend": minor
---

Add GitOps sync history: a new `provenance_events` table (migration) records when a managed entity was created, updated or deleted from its repository and when a sync failed. A resync of unchanged content is never recorded, and a failure retried every interval is recorded once until its content or error changes. Each entity keeps its newest 50 events (pruned on append). Recording history never fails a sync. New read `gitops.listProvenanceEvents({ kind, entityIds, limit, before? })` (default `provenance.read` rule, AI-exposed) returns it newest first; the system hub uses it for recent changes.

State and scale:
1. Where does the state live? The new `provenance_events` Postgres table, written by the reconciler next to the `provenance` row.
2. Same answer on every pod? Yes: reads go to the shared table.
3. Duplicated? No: `provenance` keeps the current state, `provenance_events` the append-only history.
