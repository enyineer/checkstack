---
"@checkstack/auth-backend-api": major
"@checkstack/auth-common": minor
"@checkstack/auth-backend": patch
"@checkstack/auth-frontend": patch
---

A link can no longer put its own words on the sign-in error page. `redirectToAuthError` sends only a fixed code in the address. The message travels in a cookie that lives for one minute, and the page shows it once.

- Somebody who signs in with GitHub for the first time while registration is off now sees the error page instead of raw JSON.
- Sign up, setup and every other form with a new password mark the missing password rules on the first attempt, also when another field is empty.

BREAKING CHANGES:

- `buildAuthErrorUrl` and `encodeAuthError` are gone from `@checkstack/auth-backend-api`. Return `redirectToAuthError({ message })` instead. If you copy it into another response, copy its `Set-Cookie` header too.
