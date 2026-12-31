---
"@checkstack/gitops-backend": minor
"@checkstack/gitops-common": minor
---

GitOps provenance is scoped by provider, syncs are serialized across pods, and provenance is shown only to people who can read the object.

- Each object belongs to one provider. A provider that declares a kind and name another provider already manages gets a conflict error on that document; it never reconciles into, or later deletes, the other provider's object. A forward-only migration adds the unique indexes and first resolves duplicate rows left by earlier concurrent syncs (the objects are kept).
- Two syncs of the same provider never run at once, across pods (Postgres advisory lock); a run that finds one in progress is skipped. Claiming a new name is serialized across providers, so two repositories creating the same name at once produce one object and one conflict.
- `getProvenance`, `listProvenance`, `listSyncedProvenance`, `listProvenanceEvents` and the provenance facts of `validateManifest` return only objects the caller can read (each kind's read rule, globally or through a team grant), filtered before paging. Holders of `gitops.provider.read` still see everything.
- Entity references must use the kind their field expects (`entityRefTo(kind)`, used by `toGitOpsSpec`); a reference to another kind is a validation error instead of a wrong id.
- `EntityKindDefinition` gains `readAccess`, the read rule of the managed object.
- `confirmOrphanDeletion` on an orphan that was never created no longer fails with a server error.
