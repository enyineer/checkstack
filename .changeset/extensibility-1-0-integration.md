---
"@checkstack/voice-backend": patch
"@checkstack/secrets-backend-vault": patch
"@checkstack/voice-sip-backend": patch
"@checkstack/voice-twilio-backend": patch
"@checkstack/notification-backend-api": patch
"@checkstack/telemetry-backend-api": patch
"@checkstack/gitops-github-backend": patch
"@checkstack/gitops-gitlab-backend": patch
---

Integration fixes after the extensibility contract work: saved voice provider settings (`provider.<id>`, `active-provider`) are renamed to their plugin-qualified ids on start instead of in a plugin SQL migration (a plugin migration cannot reach the platform config table, so the voice migration failed on every database), the SIP and Twilio provider configs declare their bounds and descriptions, the Vault stored config declares its option labels, the GitHub and GitLab provider types contribute from `init`, and the contract packages declare the dependencies their sources import.
