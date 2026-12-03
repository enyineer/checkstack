---
"@checkstack/automation-backend": patch
"@checkstack/script-packages-frontend": patch
---

Harden two leftovers from the security audit: the `ai_analyze` automation action now hands its run context (trigger payload, upstream artifacts, vars) to the agent runner as `untrustedContext` instead of appending it to the prompt, so the runner always renders it as a delimited data block the model must not take instructions from. The script-packages settings page only renders advisory URLs as links when they are plain http(s).
