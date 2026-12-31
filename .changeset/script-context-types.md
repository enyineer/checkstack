---
"@checkstack/automation-backend": patch
"@checkstack/integration-script-backend": patch
"@checkstack/healthcheck-backend": patch
---

The types of the generated SDK for automation scripts (its `integration` entry), the script examples of the assistant and its list of shell variables describe what an automation run passes to a script: `context.trigger`, `context.artifacts`, `context.var`, `context.repeat` and `context.automation`, and `$CHECKSTACK_TRIGGER_EVENT`, `$CHECKSTACK_TRIGGER_PAYLOAD_<FIELD>`, `$CHECKSTACK_ARTIFACT_<STEP>_<FIELD>` and `$CHECKSTACK_VAR_<NAME>`. They named `context.event` and `$CHECKSTACK_EVENT_ID` before, which no run sets, so a script the assistant wrote from them failed. A script test now also has `trigger.id` and `trigger.actor`, like a run. Saved scripts keep working: what a run passes is unchanged.
