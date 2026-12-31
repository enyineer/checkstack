---
"@checkstack/auth-backend": patch
"@checkstack/auth-common": minor
"@checkstack/auth-frontend": patch
---

A GitHub "Connect" started from an account still on its administrator-set password now lands on the auth error page with a readable reason instead of a raw 403 JSON body.

better-auth's explicit-link callback does not map a thrown `APIError` body `code` to an error redirect: it answers with the error as-is. The refusal is now shaped as the redirect itself (an `APIError("FOUND")` with its own `Location`, like the waiting-page redirect), sending the browser to the auth error page with the new `bootstrap_connect_refused` code. The error page maps that code to the shared `BOOTSTRAP_CONNECT_REFUSED_MESSAGE`, so the person sees what to do (sign in with that method from the sign-in page) rather than a JSON blob.

Every other `APIError` the account-linking hook throws now carries a body `code` too, so none of them can surface as raw JSON.
