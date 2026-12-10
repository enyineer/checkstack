---
"@checkstack/automation-backend": minor
---

automation-backend no longer ships automation templates of its own; each template is contributed by the plugin that owns its capability, so the platform never names a domain plugin's ids. Four of the five former built-in templates moved to the health-check, incident and Jira plugins and keep their old ids (`automation.<id>`) as legacy ids, so existing `?template=` links still open them. The fifth, "Page on-call on sustained degradation", was removed because the health notification subscription already covers it. Nothing stored changes: template ids are not persisted with an automation.

- Template requirements are derived, not hand-written: every trigger and action with a `connectionProviderId` adds a connection requirement, checked against the instance's integration connections (existence only, read through the integration contract) and linked to its setup page with `resolveRoute`.
- New `getAutomationTemplate` handler, and the building guidance tells the assistant to start from a fitting template (preferring ready ones) and to fill every `REPLACE_` placeholder, and to suggest a notification subscription when the operator only wants to be told about an event.
- Exports for contributors: `defineAutomationTemplate`, `qualifiedCapabilityId`, `automationPrimitiveIds` (qualified ids of `log`, `notify_user`, `ai_analyze`, `cron`, `interval`) and `validateTemplateContributions`, a test harness that runs the boot-time template validation against a plugin's own triggers and actions.
