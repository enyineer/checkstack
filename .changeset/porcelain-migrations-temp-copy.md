---
"@checkstack/backend": patch
---

Plugin migrations no longer rewrite the plugin's `drizzle/` files in place. The `"public".` schema references are stripped in a temporary copy that the migrator runs from, so starting the backend never modifies a checkout or a read-only image. The SQL the migrator runs (and hashes) is unchanged.
