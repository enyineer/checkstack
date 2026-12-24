---
"@checkstack/secrets-frontend": minor
"@checkstack/secrets-common": patch
"@checkstack/secrets-backend": patch
"@checkstack/secrets-backend-vault": patch
---

Secrets speak of replacing a value instead of rotating it: "Replace value", "Replacement schedule", "Mark as replaced" and "Last replaced". The page of a secret has one main button, and everything else sits behind "...".

"Storage backend" is now "Where secrets are kept". The local encrypted store has no connection, so nothing offers to test it or says "Not tested yet." any more.

Deleting a secret asks the same question everywhere and lists what still uses it. When Checkstack could not find out where a secret is used, the question says so instead of "Nothing uses it".
