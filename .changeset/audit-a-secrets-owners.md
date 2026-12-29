---
"@checkstack/secrets-backend": patch
---

Changing where secrets are kept no longer removes the teams that own them. The clean-up of ownership after deleted secrets now looks in every installed store, not only in the active one, and skips secrets when a store does not answer.
