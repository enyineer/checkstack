---
"@checkstack/storage-common": minor
"@checkstack/storage-backend-api": minor
"@checkstack/storage-backend": minor
"@checkstack/storage-frontend": minor
---

New platform plugin: blob storage. Features keep large and small files in one place instead of each inventing a store. Objects are content addressed (SHA-256), streamed end to end (never buffered whole), verified while they are written, grouped in per-feature namespaces and in two size classes (`small`, `large`) that each have their own adapter. Large files never go into Postgres: until an administrator chooses an adapter, features get a clear "No large-file storage is configured" state.

- **Contract (`storage-backend-api`):** `StorageService` (`registerNamespace`, `put`, `get`, `getBytes`, `head`, `has`, `delete`, `list`), the `StorageAdapter` / `StorageBackend` contract with capability flags (`maxObjectBytes`, `supportsMultipart`, `sharedAcrossPods`), `storageAdapterExtensionPoint`, typed errors and stream helpers (`Sha256Accumulator`, `verifySha256Stream`, `bytesToStream`, `streamToBytes`).
- **Platform (`storage-backend`):** the object index records which adapter holds each object, so changing the adapter is safe and reads stay correct while objects move; a pod-safe move job (verified copy, compare-and-set index flip, resumed after a crash by exactly one pod); per-namespace clean-up of unreferenced objects behind a grace period; a per-pod visibility check for shared folders; adapter settings stored encrypted in Postgres, secrets may be `${{ secrets.NAME }}` references.
- **Settings page (`storage-frontend`):** Settings > Platform > Storage with the adapter per size class, the adapter library (requirements, pros and cons), a connection test (write, read, verify, delete), usage per feature, move progress, clean-up and per-instance folder visibility. Management is global only (no team scoping).

State and scale: every piece of state (adapter selection and settings, object index, move progress, clean-up result, pod reports) is in Postgres, so any pod answers the same; adapters and namespaces are code registered identically on every pod.
