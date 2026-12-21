---
"@checkstack/voice-common": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-frontend": minor
"@checkstack/speech-neural-backend": patch
"@checkstack/speech-flite-backend": patch
"@checkstack/speech-espeak-backend": patch
"@checkstack/speech-whisper-backend": patch
"@checkstack/speech-openai-compatible-backend": patch
"@checkstack/voice-twilio-backend": patch
---

The speech library cards are easier to read. Engine names no longer break one letter per line on a phone (the title has its own row, the badges sit under it), sizes are real ("480 KB", "5 MB", "1.2 GB") and an unknown size says so instead of showing "1 MB", memory and disk use one unit (1.2 GB, not 1200 MB), strengths and limitations are bullet lists, and speed and licenses sit behind a "Speed and licenses" disclosure in plain words. "Only with" shows the call provider's name (new `onlyWithProviderName` on the library status), the recommended voice leads its group, and the "Both" badge reads "Speaks and listens".

The intro and model picker copy of the speech library no longer talks about settings, checksums or SHA-256, and a connection's API key is picked from the stored secrets (with a "new secret" option) instead of typing a secret name.
