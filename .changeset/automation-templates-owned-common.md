---
"@checkstack/automation-common": minor
---

Automation templates: ownership, requirements and a contribution helper.

- `defineAutomationTemplate` defines a template a plugin contributes and parses it at module load, so a broken template fails the contributor's tests with its id in the message. `qualifiedCapabilityId({ pluginMetadata, id })` builds a trigger or action id from the owning plugin's metadata.
- `AutomationTemplateSchema` gains optional `legacyIds`: ids a moved template was served under, so old `?template=<id>` links keep opening it. `findAutomationTemplate` resolves an id by its current or a legacy id.
- `listAutomationTemplates` now returns `AutomationTemplateInfo` items: each template with its derived `requirements` (`kind`, `id`, `label`, `satisfied`, `setupPath`) and a `ready` flag, ready-to-use templates first. The AI tool returns the same fields.
- New read procedure `getAutomationTemplate({ id })` returns one template with its full definition and requirements, so the assistant can start a draft from it.
