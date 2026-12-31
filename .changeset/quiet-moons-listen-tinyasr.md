---
"@checkstack/speech-tinyasr-backend": minor
"@checkstack/voice-backend-api": minor
"@checkstack/voice-common": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-frontend": minor
"@checkstack/voice-sip-backend": minor
"@checkstack/speech-whisper-backend": patch
"@checkstack/voice-speech-prefetch": minor
"@checkstack/ai-backend": patch
---

Add TinyASR speech recognition for phone calls in 75 languages, and recognize answers while the caller speaks.

- Add TinyASR language packs under Voices; each pack is installed and removed on its own. Where a pack for a call's language is installed, it is used unless you chose another engine for that language. Installations with Whisper do not change until a pack is added.
- A finished answer ends after half a second of quiet instead of 0.9 seconds when the speech engine hears the end of a sentence.
- Speech engines can now implement `openStream` and `prepare`, and speech library entries can declare `packs` and `gz` files.
- The docs index now reflects the speech recognition pages.
