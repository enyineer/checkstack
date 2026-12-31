---
"@checkstack/voice-common": minor
"@checkstack/voice-backend-api": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-sip-backend": minor
"@checkstack/voice-twilio-backend": minor
"@checkstack/ai-backend": patch
---

People may speak while a phone call thinks or talks. Words added before the
answer join the turn and the assistant is asked once with everything, actions
wait until the caller is quiet, and callers can speak over answers and
questions (new "Let callers interrupt" switch, on by default). The call never
acts on the echo of its own words.

`VoiceProviderHost` gained `bargeIn`, `CallResponder.respond` takes an optional
`signal`, `PlaceCallArgs` has an optional `bargeIn`, and the `speech` event may
carry `matchText` and `turn`.
