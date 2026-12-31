---
"@checkstack/auth-backend": patch
"@checkstack/auth-common": minor
"@checkstack/auth-frontend": patch
---

Connecting an AI tool grants exactly what the approval page shows.

- **Allow** is available once the page knows what the connection may change. A read-only connection no longer holds permissions to change things, and the page lists what the app gets instead of what it asked for.
- An approval that does not name what it allows is refused, and a connection that holds no write level is read-only. An app connected before write levels existed that was granted single permissions by name has to be connected again to change things.
- Apps can only be added through the registration that administrators control.
- AI tools can no longer be turned on with a plain `http://` address that is not this machine; the message says which address to change. An installation that has them on already starts normally again and logs why AI tools cannot connect.
