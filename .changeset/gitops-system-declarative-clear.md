---
"@checkstack/catalog-backend": major
---

GitOps `System` and `Environment` are declarative: removing `metadata.description` from a manifest now clears the stored description (an absent field reached the update as "leave unchanged", so it could never be removed). The catalog update services accept `description: null` to clear it.

BREAKING CHANGES:

- GitOps: an explicit empty `System.groups: []` or `System.environments: []` is now the desired (empty) set and detaches every membership; before, an empty list was a no-op. Omitting the namespace still leaves memberships untouched.
