---
"@checkstack/secrets-frontend": minor
---

New shared `SecretPicker` (search the stored secrets, pick one, or create one inline) and `SecretCreate`, moved here from the HTTP flow editor. "New secret..." works for a caller who may create secrets only through a team grant: the shared team picker asks for the owning team when the caller lacks the global rule, and the team is passed to `createSecret`.
