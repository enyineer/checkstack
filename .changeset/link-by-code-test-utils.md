---
"@checkstack/test-utils-backend": minor
---

Add `createFakeVerificationService`, an in-memory stand-in for `coreServices.verification`. Like the real service, it binds codes to a user and a purpose, allows each code once, locks after too many wrong attempts, replaces an open code on re-issue and enforces request limits.
