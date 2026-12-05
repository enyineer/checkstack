---
"@checkstack/ai-backend": minor
"@checkstack/ai-common": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/automation-backend": minor
"@checkstack/catalog-backend": minor
"@checkstack/incident-backend": minor
"@checkstack/maintenance-backend": minor
---

Calmer, platform-wide assistant prompts; tool results are untrusted data; domain prose moves to the plugins.

BREAKING CHANGES (ai-backend): `buildChatSystemPrompt` no longer takes `automationTools`, `onboardingTools` or `modelFamily` (the "Calibration" section is gone), and the chat prompt no longer carries the automation-building and onboarding playbooks. `AUTOMATION_BUILDING_INSTRUCTION` and `ONBOARDING_INSTRUCTION` moved out of `chat/system-prompt.ts` into `@checkstack/automation-backend` and `@checkstack/healthcheck-backend`, which contribute them through `aiGuidanceExtensionPoint`. `buildHeadlessSystemPrompt` takes optional `availableNames` and no longer embeds the date line (the runner adds a "Current time" section).

- Every tool result the chat loop and the headless agent feed back to the model is wrapped as an `<untrusted_data source="<tool>">` block through the SDK `toModelOutput` hook; the raw value still reaches the UI, audit and persisted history, and confirm cards, applied results and duplicate notices keep their structure. The chat prompt now includes `UNTRUSTED_DATA_INSTRUCTION`.
- The prompts were rewritten in calm prose with the reason behind each rule and no all-caps emphasis. The scope line covers the whole platform, the prompt explains tool discovery (`ai.findTools`), and every tool reference is a `{{tool:...}}` placeholder resolved against the available tools; sections drop out when the tools they rely on are unavailable.
- New `prompt-sections.ts` exports the generic sections (access scope, untrusted data, discovery, investigation, ids, dates) so the MCP server can build its instructions from the same text.
- Hand-authored tool descriptions across ai, automation, catalog, healthcheck, incident and maintenance use placeholders, drop all-caps shouting, and disambiguate the health-check and automation `listCapabilities` / `getCapabilitySchema` / `getScriptContext` / `testScript` pairs. The `automation-author` builtin skill no longer duplicates the playbook.
- ai-common: the ai contract exposes `listSkills`, `createSkill`, `updateSkill`, `deleteSkill`, `listMemories` and `setMemoryAlwaysInject` as tools, covers `deleteMemory` with `ai.deleteMemory`, and gives every remaining exclusion a specific reason.
