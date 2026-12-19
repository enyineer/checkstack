---
"@checkstack/voice-common": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-frontend": minor
---

Voice calls: a text-to-speech engine must be installed or connected before a provider that speaks with Checkstack's engines (SIP) can be activated.

Checkstack ships no speech engine, so there is no built-in voice. `setActiveProvider` is refused with "Install a text-to-speech engine in Settings > Voice > Speech library first" until an engine is Ready on at least one server or a speech server or cloud connection is saved (Twilio speaks through Twilio and needs none). Uninstalling the last working engine while such a provider is active is refused too (blocked, not just warned). The decision is one pure function shared by the backend and the UI (`evaluateSpeechReadiness`, `evaluateSpeechUninstall` in `@checkstack/voice-common`).

The provider settings show a required "Install a voice" step before the activate button, which stays disabled with the reason: one click installs the recommended engine (Flite: robotic but small), with live per-server progress, failure reason and retry, and a link to the full library. `listProviders` now returns `usesPlatformSpeech` and `getSpeechLibrary` returns `recommendedVoiceId`.

State and scale: the verdict is derived on every request from the shared speech library state (`speech_installs` and the per-pod rows in Postgres), so every pod returns the same answer.
