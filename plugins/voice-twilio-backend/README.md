# Voice Twilio Backend

Twilio Programmable Voice provider for the voice platform.

- `src/provider.ts` - `VoiceProvider`: creates the call through Twilio's REST API, `test()`.
- `src/webhook.ts` - the signed webhooks (`/api/voice-twilio/hooks/{twiml,gather,status}`).
- `src/signature.ts` - `X-Twilio-Signature` validation (HMAC-SHA1 over the URL and sorted form parameters).
- `src/twiml.ts` - translation of the interpreter's commands into TwiML.
- `src/schema.ts` / `src/store.ts` - the per-call table the webhooks coordinate through (any pod can answer).

See the admin guide at `docs/src/content/docs/user-guide/` (voice) and the developer note at
`docs/src/content/docs/developer-guide/internals/voice-twilio-provider.md`.
