---
"@checkstack/storage-backend": minor
"@checkstack/storage-frontend": patch
"@checkstack/storage-common": patch
"@checkstack/secrets-common": minor
"@checkstack/storage-s3-backend": patch
"@checkstack/storage-local-backend": patch
"@checkstack/voice-speech-prefetch": patch
---

Storage settings do what the page says, and a full disk no longer leaves damaged files.

- The access keys of S3 storage can be references to named secrets (`${{ secrets.S3_SECRET_KEY }}`). They are read when the storage is used, a missing secret is named in the connection test, and the Secrets page lists the storage as a user of the secret.
- When you save or test storage settings with a new address, enter the access keys again. Saved keys are only sent to a new address, and a secret can only be named, by people with the permission "Use secrets in configuration".
- A field that you empty, such as the S3 endpoint or the folder in the bucket, is cleared. Before, the old value stayed.
- The local folder refuses a file that did not fit on the disk completely. A stored file with the wrong size counts as missing and is stored again.

For plugin authors: `@checkstack/secrets-common` exports `findAddedSecretReferences`.
