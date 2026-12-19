---
"@checkstack/secrets-common": major
---

The `secrets.changed` hook payload documents that the `change` kinds can grow (`SECRET_CHANGE_KINDS` lists `created`, `rotated`, `deleted` today) and a subscriber must ignore a kind it does not know, so `change` is an open bounded string on the wire.

BREAKING CHANGES:
- `secretsChangedPayloadSchema.change` is typed `string` instead of the closed union `"created" | "rotated" | "deleted"`: an exhaustive `switch` on it no longer type-checks. Compare against `SECRET_CHANGE_KINDS` and ignore the rest.
