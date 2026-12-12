---
"@checkstack/gitops-backend": patch
---

The cross-provider claim lock now covers only claiming a new name, never the reconcile. The first sync of a new (kind, name) writes a claim (a provenance row that counts as the owner) under the short lock and then creates the object without holding it, so a reconcile that outlasts the lock pool's idle-in-transaction timeout no longer fails after its object was created, and a failed create leaves the claim for the next sync instead of an untracked object. The one-owner index rejects a racing second claim with the usual ownership conflict.
