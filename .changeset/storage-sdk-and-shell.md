---
"@checkstack/common": minor
"@checkstack/scripts": patch
"@checkstack/test-utils-backend": minor
---

Storage platform plumbing: `storage` is a reserved settings noun (`/settings/storage`); the dependency-direction guard lists `storage` as a platform plugin; the real-protocol test stack gains a MinIO service (`itServices.minio`) for the S3 adapter tests.
