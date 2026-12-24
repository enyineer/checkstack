---
"@checkstack/storage-frontend": minor
"@checkstack/storage-common": patch
"@checkstack/storage-backend": patch
"@checkstack/storage-backend-api": patch
"@checkstack/storage-local-backend": patch
"@checkstack/storage-postgres-backend": patch
"@checkstack/storage-s3-backend": patch
---

Storage settings no longer let you lose files by accident:

- A storage option is tested before Checkstack switches to it. If the test fails, nothing changes.
- Changing the folder or bucket of an option that already holds files asks first, because those files would no longer be found.
- The page says that your choice applies to new files and that stored files stay readable until you move them.
- Plain words everywhere: storage option, small and large files, server. "Postgres" is now "PostgreSQL".
