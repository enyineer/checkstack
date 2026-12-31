---
"@checkstack/secrets-backend-api": patch
"@checkstack/storage-backend-api": patch
"@checkstack/storage-backend": patch
"@checkstack/storage-common": patch
"@checkstack/storage-frontend": patch
"@checkstack/voice-backend-api": patch
"@checkstack/voice-backend": patch
"@checkstack/voice-common": patch
"@checkstack/voice-frontend": patch
"@checkstack/storage-local-backend": patch
"@checkstack/storage-postgres-backend": patch
"@checkstack/storage-s3-backend": patch
"@checkstack/voice-twilio-backend": patch
---

Remove a stale `checkstack.engines` range (`^0.149.0`) that excluded Checkstack 1.0, so the package could not be published for the release candidate.
