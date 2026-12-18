---
"@checkstack/automation-backend": minor
"@checkstack/oncall-common": major
"@checkstack/voice-backend-api": major
"@checkstack/secrets-common": major
---

Hook ids follow the `<plugin>.<noun>.<event>` convention and every hook declares `version` and `description`.

BREAKING CHANGES:

- `oncall.on-call-changed` is now `oncall.on-call.changed`, `voice.speechLibrary.changed` is now `voice.speech-library.changed`, `secrets.changed` is now `secrets.secret.changed` and `automation.target.membershipChanged` is now `automation.target.membership-changed`. Each keeps the old id in `legacyIds`, so deliveries queued under it still reach their consumers; the exported hook constants keep their names, so subscribers through them need no change. Anything that matched on the literal id string (an integration event filter, an automation trigger on the hook id) must use the new id.
- `automation.entity.changed` and `automation.target.membership-changed` are marked `internal` (plumbing of automation-backend, not a plugin contract).
