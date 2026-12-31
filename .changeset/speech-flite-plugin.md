---
"@checkstack/speech-flite-backend": minor
---

New plugin `@checkstack/speech-flite-backend`: the Flite (CMU) text to speech engine, moved out of `@checkstack/voice-backend`. It registers its speech library entry and its engine through the public extension points of `@checkstack/voice-backend-api` only. The entry id (`flite`), its metadata and its pinned downloads are unchanged. The engine id is now qualified: `speech-flite.flite`. Flite speaks English only (`locales: ["en"]`).
