---
"@checkstack/gitops-backend": patch
"@checkstack/backend": minor
---

GitHub and GitLab providers keep syncing from the right host while instances of version 0.x still run during an upgrade, also when the first start of the new version stops halfway.

A plugin can now name migrations that must be committed together, in `drizzle/commit-together.json`. All others are still committed one by one.
