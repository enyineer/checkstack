---
"@checkstack/speech-espeak-backend": minor
---

New plugin `@checkstack/speech-espeak-backend`: the espeak-ng text to speech engine (GPL-3.0, installed on request), moved out of `@checkstack/voice-backend`. It registers its speech library entry and its engine through the public extension points of `@checkstack/voice-backend-api` only. The entry id (`espeak-ng`), its metadata and its pinned downloads are unchanged. The engine id is now qualified: `speech-espeak.espeak-ng`. A binary already on the server (`ESPEAK_NG_PATH` or the PATH) is still used when the library entry is not installed.
