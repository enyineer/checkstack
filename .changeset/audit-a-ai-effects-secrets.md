---
"@checkstack/ai-backend": patch
"@checkstack/secrets-common": patch
---

Secrets you set through the assistant are no longer kept in readable form.

The arguments of a proposed change are encrypted while the change waits for your click and removed once it is applied, fails or expires. The confirm card, the audit log and the stored conversation show a mask instead of the value. The upgrade removes the arguments of closed proposals from earlier versions, and the stored tool calls of chat turns that set a secret. What you type into the chat yourself is still stored as you typed it. A change that fails is now recorded as failed in the AI audit log.
