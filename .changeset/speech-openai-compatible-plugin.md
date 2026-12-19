---
"@checkstack/speech-openai-compatible-backend": minor
---

The OpenAI audio API and the self-hosted OpenAI-compatible server moved out of `@checkstack/voice-backend` into one new plugin, `@checkstack/speech-openai-compatible-backend` (pluginId `speech-openai-compatible`), because both speak the same `/audio/speech` and `/audio/transcriptions` protocol. It contributes the entries `openai-compatible-server` and `openai-audio` (ids unchanged) with their new `connection` blocks (the OpenAI entry pins its base URL), a connection test that speaks a phrase and transcribes it back, and four engines. Engine ids are now qualified: `openai-audio-tts`, `openai-audio-stt`, `openai-compatible-server-tts` and `openai-compatible-server-stt` became `speech-openai-compatible.<id>`. All HTTP goes through the outbound network service; the saved connection is read from `registration.connection()`.
