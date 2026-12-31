---
"@checkstack/storage-local-backend": minor
---

New storage adapter: local folder (the instance's data folder, or a configured absolute path such as a shared mount). Writes go to a temp file that is hashed while written and renamed onto its sharded final path only when the SHA-256 and size match (atomic). Streams with the memory of one chunk. Every instance writes a marker into the folder so the Storage page can warn when instances do not see the same folder.
