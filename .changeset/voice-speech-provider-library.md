---
"@checkstack/voice-common": major
"@checkstack/voice-backend-api": major
"@checkstack/voice-backend": major
"@checkstack/voice-frontend": major
"@checkstack/voice-sip-backend": minor
---

Speech provider library for voice calls. Install a local engine (Flite, espeak-ng, whisper.cpp models), connect an OpenAI-compatible speech server or OpenAI, or use Twilio's own speech, with per-server requirement checks, install progress, license acknowledgement and per-locale defaults. Installing writes shared desired state; every app pod reconciles its own data volume, one pod downloads each file (database lease) and shares it through the storage platform, and call jobs run only on pods whose speech engines are ready.

BREAKING CHANGES:

- espeak-ng (GPL-3.0) is no longer installed in the Docker image; it is an install-on-request library entry. whisper.cpp is built from the pinned MIT source instead of the Alpine package (which pulled GPL codecs into the image). No text-to-speech engine is available until an administrator installs one from Settings, Voice calls, Speech providers.
- `createSpeechModelStore` takes `fetchVerified` (the outbound network service) instead of `fetchFn`; model downloads use mirrors, proxy and trusted CAs.
- The `getSpeechRecognition`, `enableSpeechRecognition` and `removeSpeechModel` RPCs stay; new RPCs `getSpeechLibrary`, `installSpeechEntry`, `uninstallSpeechEntry`, `configureSpeechServer`, `testSpeechServer`, `setSpeechDefaults`.
- New tables `speech_installs`, `speech_pod_installs`, `speech_download_leases` (new migration, append-only).
- `VoiceProvider.usesPlatformSpeech` marks providers that speak and listen through the platform's engines.
