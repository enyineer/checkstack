---
"@checkstack/automation-frontend": patch
"@checkstack/voice-frontend": patch
"@checkstack/ai-frontend": patch
"@checkstack/oncall-frontend": patch
---

Move hand-rolled panels, chips, toggles, disclosures, tables, error text and pickers in the automation, voice, AI assistant and on-call screens onto the shared `@checkstack/ui` components for a consistent look. On-call page timelines and details now show times in the configured display time zone instead of the browser zone, and automation run and list times use the shared relative-time component.
