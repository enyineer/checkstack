---
"@checkstack/secrets-common": minor
"@checkstack/secrets-backend": patch
---

One shared rule for stored secrets and changed addresses.

`@checkstack/secrets-common` now has `authorizeStoredSecretUse`, `findStoredSecretRedirects`, `formatStoredSecretRedirects` and `withStoredSecrets`. Plugins use them to ask for a stored secret again when a save or a test changes where it goes, when a reference is moved to another field, or when a script that can read it changes. `scanDestinationSecretScope` moved to the same package (`@checkstack/secrets-backend` still exports it) and now also counts a secret reference that was moved to another field.
