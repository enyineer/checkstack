---
"@checkstack/healthcheck-frontend": minor
---

Test now takes one optional shape for a run, shared by every step editor through the collector editor host: cut a multi-step item after a step, or merge a one-off patch over an item's config or the strategy config (for example `upToStep` and screenshots for every step) without saving it. The host also tells a field editor why the server cannot run the check type (the strategy's readiness reason).
