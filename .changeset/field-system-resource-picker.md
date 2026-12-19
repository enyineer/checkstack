---
"@checkstack/auth-common": major
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
---

Add `auth.pickResources`, the caller-scoped search behind every resource picker: resources of one type the caller may `read` or `manage` (global rule or team grant), searched by name a page at a time, plus the state of the ids already selected (a selection the caller can no longer see is reported as not accessible instead of disappearing). auth-frontend renders every `field.resource(...)` field with it, and contributes the users options list.

BREAKING CHANGES:
- `AUTH_USER_OPTIONS_RESOLVER` is now a `defineOptionsResolver` reference (id `auth.users`). Reference it in a schema as `"x-options-resolver": AUTH_USER_OPTIONS_RESOLVER.id` or `field.options(AUTH_USER_OPTIONS_RESOLVER)`.
