---
"@checkstack/storage-s3-backend": patch
---

A large upload to S3 no longer stays in memory after its parts are stored. The time limit of each request kept the uploaded part until it ran out, also when the request had long succeeded.
