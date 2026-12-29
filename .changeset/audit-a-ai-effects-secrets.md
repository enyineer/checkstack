---
"@checkstack/ai-backend": patch
"@checkstack/common": minor
"@checkstack/automation-common": patch
"@checkstack/automation-backend": patch
"@checkstack/healthcheck-common": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/secrets-common": minor
"@checkstack/ai-common": patch
---

Secrets you set through the assistant are no longer kept in readable form.

The arguments of a proposed change are encrypted while the change waits for your click and removed once it is applied, fails or expires. The confirm card, the audit log and the stored conversation show a mask instead of the value. The upgrade removes the arguments of closed proposals from earlier versions, and the stored tool calls of chat turns that set a secret, a health check or an automation. The text of those turns stays. Which fields of a health check or an action are secrets is read from the plugin's own settings, whatever their names. A card still shows the name of every stored secret a call uses, also when other text stands next to it, so you see what you approve. The assistant can no longer save the mask itself as a value.

Plugin authors: `maskAroundSecretReferences` and `splitSecretReferences` from `@checkstack/secrets-common` hide a value but keep its `${{ secrets.NAME }}` references. `registryConfig` takes `validatedByOwner` for a config your own procedure validates.

What you type into the chat yourself is still stored as you typed it. A change that fails is now recorded as failed in the AI audit log.
