---
"@checkstack/voice-twilio-backend": minor
---

Add the Twilio voice provider.

`@checkstack/voice-twilio-backend` places calls through Twilio's REST API and drives them from webhooks. It translates the compiled call flow into TwiML (`<Say>`, `<Gather input="dtmf">` for key steps, `<Gather input="speech dtmf">` with phrase hints for listen steps, `<Pause>`, `<Hangup>`), reports Twilio's own speech result and confidence without transcribing again, and maps call statuses and key presses onto the platform's call events. Every webhook is verified with `X-Twilio-Signature` against the configured public address before anything else is read; replays, duplicate requests and unknown calls are refused or answered idempotently. All state a webhook needs is in Postgres (a small per-call table plus the voice platform's call record), so any pod can answer the next request. `test()` checks the credentials or places a one-sentence call. Includes TwiML snapshot tests, Twilio's signature test vector, a contract test against the real voice backend and a skipped-by-default smoke test for a real account (`twilio.smoke.it.test.ts`, plus an on-demand workflow).

State and scale: the call row (`twilio_calls`: turn counter, last TwiML, handled status callbacks) is the only plugin state, in Postgres; a read returns the same answer on every pod and webhooks for one call are serialized by its row lock.
