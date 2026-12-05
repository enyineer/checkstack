---
"@checkstack/dashboards-backend": minor
"@checkstack/auth-common": minor
"@checkstack/auth-frontend": minor
---

AI agents with browser tools and vision can check the dashboards they build. The new `dashboards.inspect` tool, and the applied result of `dashboards.propose`, return a text picture of the layout plus a `viewUrl`, a `signInUrl` and (for public dashboards) a `publicUrl`, with steps for checking a screenshot. The "Building dashboards" guidance now ends with that check.

The sign-in page accepts `?returnTo=<path>` and opens that page after signing in (credential, custom-form and social sign-in). Only same-origin paths are followed. `@checkstack/auth-common` exports `AUTH_RETURN_TO_PARAM` and `signInPathReturningTo()`.
