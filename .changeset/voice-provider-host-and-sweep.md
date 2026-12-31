---
"@checkstack/voice-backend-api": minor
"@checkstack/voice-backend": minor
---

Webhook-driven voice providers and a sweep for lost calls.

`@checkstack/voice-backend-api` adds `voiceProviderHostRef` (`VoiceProviderHost`): a provider whose calls are driven by webhooks on any pod (Twilio) reads a call's flow and interpreter state, reports events and fetches its saved settings through it instead of through the pod-local `onEvent`. Every method is scoped to the calling provider.

`@checkstack/voice-backend` provides that host from the call record in Postgres and adds a once-a-minute job that fails calls stuck in `queued`, `placing`, `ringing` or `answered` for 20 minutes with the reason "no result from provider", through the normal event path (timeline, `voice.call.finished` hook).

State and scale: no new state; the host and the sweep read and write the existing `call_records` table, so every pod sees the same calls, and the sweep is safe on every pod at once because the event reducer locks the row and ignores a call that already ended.
