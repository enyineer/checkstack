---
"@checkstack/voice-backend": patch
"@checkstack/voice-common": patch
---

The voice status says that speech recognition is being installed, instead of that no speech server is connected. Switching to another speech model keeps the old model in use until the new one is downloaded. An assistant that previews a voice gets the length and the text, not the audio.
