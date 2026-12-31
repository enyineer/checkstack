---
"@checkstack/voice-common": minor
"@checkstack/voice-backend-api": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-frontend": minor
---

New voice platform: phone calls with a script people can change. Call flows (ordered say / ask-for-key / listen / pause / hang-up steps with English texts and a locale map ready for more languages), a pure call interpreter ("press 1 to acknowledge", invalid key and repeat limits, timeouts, spoken answers through a phrase matcher), assistant-written `say` steps with a required fallback, a validator (every jump exists, an acknowledge is reachable, only documented variables), team-scopable `voice.call-flow` access with a seeded global default flow, and the `VoiceProvider`, `TtsEngine`, `SpeechToTextEngine` and `CallConversationEngine` extension points. Includes a built-in espeak-ng text-to-speech engine with a shared-cache prompt cache, a `voice` notification strategy where an acknowledge key resolves the notification like a chat button, queue-based idempotent call placement with call records, a `fake` provider for tests and development, and the call builder in Settings > Organization > Voice calls with live validation, a script preview and a test call to your own number.

The runtime images now install `espeak-ng`.
