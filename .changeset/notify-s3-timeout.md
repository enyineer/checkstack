---
"@checkstack/storage-s3-backend": patch
---

S3 requests fail after a time limit that grows with the upload size, instead of
waiting on an endpoint that does not answer.
