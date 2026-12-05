---
"@checkstack/auth-common": patch
---

Keep the sessions and connected-apps procedures out of the AI tool surface. Session lists carry IP addresses and device details that should not enter a model transcript, and revoking sessions or OAuth clients could cut off the agent's own connection, so each procedure declares an `ai.exclude` reason. Users and admins manage sessions in the UI.
