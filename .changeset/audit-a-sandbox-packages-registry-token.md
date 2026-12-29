---
"@checkstack/script-packages-backend": minor
"@checkstack/script-packages-common": minor
"@checkstack/script-packages-frontend": patch
---

The access token of your npm registry is only sent to the host you entered it for.

- When you change the address of the registry to another host, enter the token again or remove it.
- A registry for one scope (`@acme`) on another host than the main registry no longer gets the main token. If it needs one, set its own `authToken` with `setRegistryConfig`.
- Registry addresses and tokens with spaces, line breaks or `$` are refused. Enter the token itself, not the name of a variable.
- Package installations no longer see the settings of the server in their environment.
