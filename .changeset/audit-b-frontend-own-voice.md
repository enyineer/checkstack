---
"@checkstack/voice-common": minor
"@checkstack/voice-backend": patch
"@checkstack/voice-frontend": patch
---

With a phone provider that brings its own voice, such as Twilio, the test call works and the settings no longer say that calls have no voice.

`getVoiceStatus` returns `activeProviderUsesPlatformSpeech`.
