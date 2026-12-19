---
"@checkstack/auth-common": patch
---

`listUserIdentityFacts` is also callable by the `oncall` plugin (service scope), which matches the people of an external on-call schedule (GoAlert, ...) to Checkstack users by verified email only.
