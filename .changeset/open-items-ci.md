---
"@checkstack/backend": patch
"@checkstack/storage-s3-backend": patch
"@checkstack/scripts": patch
---

Saving what visitors may see works again while public dashboards are allowed. Large uploads to S3 no longer keep every uploaded part in memory. New plugins from the templates mark the address a secret is sent to, limit the size of answers, and check the address of a health check before connecting.
