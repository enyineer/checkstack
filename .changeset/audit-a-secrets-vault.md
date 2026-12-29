---
"@checkstack/secrets-backend-vault": minor
"@checkstack/secrets-backend": minor
"@checkstack/secrets-backend-api": patch
"@checkstack/secrets-common": minor
"@checkstack/secrets-frontend": patch
"@checkstack/common": minor
---

HashiCorp Vault works as a store for secrets.

- `${{ secrets.NAME }}` is now read from the entry `NAME` in a folder of the KV version 2 engine. The folder (default `checkstack`) and the key that holds the value (default `value`) are new settings. Before, the names had to be added to the database by hand. Entries added that way keep working. Checkstack now also needs the right to list the folder; the connection test says how many secrets it found.
- Changing the address, the namespace or the sign-in method asks for the credential again, for a test and for a save. This applies to every store for secrets whose settings mark those fields with `destination: true`, which `field.enum` now accepts too.
- A new credential is used by all parts of a scaled-out installation at once. Before, the others kept the old one until a restart.
- When Vault ends a session early, Checkstack signs in again instead of failing until the session would have ended. A session that still works is kept when Vault only refuses one entry.
- Every request to Vault has a time limit of 10 seconds, so an unreachable Vault no longer blocks other checks for minutes.
- The secret page shows "Not known" instead of a date when the store does not say when a secret was created or changed (`timesUnknown` in the list of secrets).
