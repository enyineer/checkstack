---
"@checkstack/storage-s3-backend": minor
---

New storage adapter: S3-compatible object storage (AWS S3, MinIO, Cloudflare R2, Google Cloud Storage interoperability keys). Signs its own SigV4 requests over `fetch`: multipart upload in 16 MiB parts that is aborted when the SHA-256 does not match (a wrong object never becomes visible), ranged reads, path-style or virtual-hosted addressing, an optional prefix, and an optional certificate authority, and "Trust Checkstack's certificates" (default on) so the outbound network's trusted certificates apply to the endpoint too. Credentials are `secret()` fields stored encrypted, or `${{ secrets.NAME }}` references.
