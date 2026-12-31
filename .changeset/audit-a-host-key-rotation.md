---
"@checkstack/backend": patch
---

The key rotation command (`reencrypt-secrets`) now moves the secrets of the local store and the credentials of GitOps providers to the new key. Before, it skipped them and still said that the old key could be dropped. It now ends with an error when it cannot find a store, and lists rows it could not decrypt.

If you rotated the key before this version, put the old key back into `ENCRYPTION_MASTER_KEY_PREVIOUS`, run the command again, and drop the old key when it says so.
