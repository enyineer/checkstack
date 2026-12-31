---
"@checkstack/frontend-api": major
"@checkstack/auth-frontend": patch
---

A frontend API is checked against its ref. `FrontendPlugin.apis` used to accept any factory for any ref, so a wrong implementation compiled and failed in the first component that called it.

BREAKING CHANGES:

- `FrontendPlugin.apis` takes `defineApi({ ref, factory })` values. A raw `{ ref, factory }` object no longer compiles, and neither does a factory that returns another type than the ref was created with.
