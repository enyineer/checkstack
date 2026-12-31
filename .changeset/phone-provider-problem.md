---
"@checkstack/voice-common": major
"@checkstack/voice-backend-api": major
"@checkstack/voice-backend": minor
"@checkstack/voice-frontend": minor
"@checkstack/voice-sip-backend": minor
"@checkstack/voice-twilio-backend": minor
"@checkstack/notification-backend-api": minor
"@checkstack/notification-backend": minor
"@checkstack/problems-backend": patch
"@checkstack/oncall-backend": minor
"@checkstack/speech-openai-compatible-backend": patch
---

Raise a "Phone calls are not working" problem when the phone provider cannot place calls, before an alert call fails.

The active provider is checked every five minutes without calling anybody, and every call says whether a failure was the provider's or the callee's. Whoever may manage the phone provider is told, on every channel except the phone. The provider settings show the reason and a Test button. A notification channel can now decline alert types with `acceptsAlertType`.

A call that fails because the provider rejects the sign-in or is set up wrong is not dialed again. When every delivery to everybody on an escalation step has finally failed, with at least one failed phone call, the next step starts at once.

BREAKING CHANGES:
- `CALL_LIFECYCLE_EVENTS` is removed from `@checkstack/voice-common`. Use `CallEvent["type"]`.
- A `failed` `CallEvent` requires `failure: { cause, stage?, message }` and no longer takes `detail`.
- `VoiceProvider.testConnection` returns `PhoneConnectionTestOutcome`: a passed check needs `checked`, a failed one needs `failure`.

Stored speech is rendered again when a speech engine's own settings change how it
sounds (the speech server's address, model or voice): engines report it with the
optional `TtsEngine.soundVersion`. A call whose alert was taken care of while its
speech was prepared is not dialed.
