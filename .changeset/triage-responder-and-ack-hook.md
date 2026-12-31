---
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/triage-frontend": minor
---

Home rows show "Responder: <name>" next to the owner team, fed through the new `triageResponderExtensionPoint`. Acknowledging a system now emits `triageHooks.systemAcknowledged` (`triage.system.acknowledged`) once the acknowledgement is stored, so domain plugins such as on-call can react; a failing emit never fails the acknowledge.
