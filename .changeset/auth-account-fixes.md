---
"@checkstack/auth-backend": patch
---

Sign-in and access fixes: directory roles and the takeover of a bootstrap
account are applied together, "Update users whenever they sign in" also updates
the email address, API applications see their own permissions, rules that
plugins register after start are valid OAuth scopes, old rate limit counters are
removed, and permission explanations consider the create grant.
