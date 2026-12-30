---
title: "Twilio voice provider"
description: "How voice-twilio-backend places calls through Twilio's REST API and drives them from signed TwiML webhooks on any pod."
---

This page is for people who change the Twilio provider. To write a voice provider of your own, read [Voice](/checkstack/developer-guide/backend/voice/).

`plugins/voice-twilio-backend` is a voice provider for Twilio Programmable Voice. Unlike the SIP provider it cannot run a call flow in one process: Twilio owns the call and asks Checkstack what to say next over HTTP, and each of those requests lands on whichever pod the load balancer picks. It depends only on `@checkstack/backend-api`, `@checkstack/common` and `@checkstack/voice-backend-api`. For the operator view see [Connect Twilio for voice calls](/checkstack/user-guide/guides/connect-twilio-for-voice-calls/).

## How a call runs

1. `placeCall` records the call in the plugin's own table and creates the call with `POST /2010-04-01/Accounts/{sid}/Calls.json`, giving Twilio an answer URL (`hooks/twiml?callId&turn=0`) and a status callback (`hooks/status?callId`). It then returns; nothing is held in memory.
2. When the callee answers, Twilio posts to `hooks/twiml`. The webhook reads the call's flow and interpreter state from the voice platform, reports `answered`, runs the shared interpreter and returns TwiML.
3. A `<Gather>` posts the result (`Digits`, or `SpeechResult` and `Confidence`) to `hooks/gather`. The webhook reports a `digits`, `speech` or `timeout` event and returns the next TwiML. The platform derives the outcome (acknowledge, decline, ...) from the events with the same interpreter, then resolves the notification's acknowledge handle.
4. Status callbacks (`ringing`, `completed`, `busy`, `no-answer`, `failed`, `canceled`) become `ringing`, `completed`, `busy`, `no_answer` and `failed` events.

## Reaching the platform from any pod

`placeCall`'s `onEvent` only exists on the pod that placed the call, so a webhook-driven provider reports through `voiceProviderHostRef`, a service the voice platform provides:

```ts
import { voiceProviderHostRef } from "@checkstack/voice-backend-api";

env.registerInit({
  deps: { host: voiceProviderHostRef, rpc: coreServices.rpc },
  init: async ({ host, rpc }) => {
    // host.getCall({ providerId, callId })    -> flow + interpreter state (Postgres)
    // host.reportEvent({ providerId, event }) -> applied in its own short transaction
    // host.respond({ providerId, callId, stepId, transcript }) -> assistant decision (assistant listen nodes)
    // host.resolveConfig({ providerId })      -> saved settings, secrets decrypted
    rpc.registerHttpHandler({ handler: myWebhookHandler, path: "/hooks" });
  },
});
```

Every method is scoped to the provider id: a provider can only read and report calls that were placed with it. Whatever the next TwiML needs comes from the call record, never from memory (see [state and scale](/checkstack/developer-guide/backend/voice/)).

## The turn protocol

The plugin keeps one row per call (`twilio_calls`) with a `turn` counter. Every TwiML answer embeds the turn its next request must carry. A webhook runs under the row's lock, so requests for one call apply one at a time across pods:

| Request turn | Result |
|--------------|--------|
| equal to the stored turn | Applied; the turn advances and the TwiML is stored. |
| one below | A duplicate (Twilio retried): the stored TwiML is returned and nothing is applied again. |
| older | Refused with 410 (replay). |
| above | Refused with 400. |

Status callbacks are deduplicated by `<status>:<SequenceNumber>`. An unknown call id answers 404. A report that throws saves nothing, so Twilio's retry is applied.

One webhook of a call is applied at a time, on any pod, under an advisory lock. The lock is held on the lock pool, so handling a webhook never keeps a connection of the pool its own queries need, and the assistant is never asked while the lock is held.

With the thinking sound on, a spoken answer the assistant has to decide is not worked out inside the webhook. The first request stores it on the call row (`twilio_calls.pending`), starts the assistant and, unless it is done within half a second, returns `<Gather input="dtmf"><Play>hooks/thinking.wav</Play></Gather>` and a `<Redirect>` to `hooks/wait`. That request returns another round until the answer is stored, on whichever pod it lands, so no webhook comes near Twilio's 15 second limit and a step's whole `assistantSeconds` applies. A key pressed during a round wins. If the pod working on it is gone, the answer is given up 3 seconds after the step's budget and the call says it cannot answer. `GET hooks/thinking.wav` is public and unsigned: it is a fixed sound.

## Signature validation

`validateTwilioSignature` implements Twilio's documented algorithm: HMAC-SHA1 over the full public URL followed by every form parameter sorted by name as `name` + `value`, base64, compared in constant time. The URL is rebuilt from the configured **Public base URL** plus the request path and query (the pod sits behind a proxy), and both spellings of the default port are accepted. The check runs before the call id is looked at, and a body over 64 KiB is refused unread.

```ts
import { computeTwilioSignature } from "@checkstack/voice-twilio-backend";

// The worked example from Twilio's webhook security documentation.
computeTwilioSignature({
  authToken: "12345",
  url: "https://mycompany.com/myapp.php?foo=1&bar=2",
  params: { CallSid: "CA1234567890ABCDE", Caller: "+14158675310", Digits: "1234", From: "+14158675310", To: "+18005551212" },
}); // "GvWf1cFY/Q7PnoempGyD5oXAezc="
```

## TwiML translation

| Interpreter command | TwiML |
|---------------------|-------|
| `say` | `<Say voice language>` (language from the locale, a matching Polly voice unless configured) |
| `gather` (a `keypress` node) | `<Gather input="dtmf" numDigits="1" finishOnKey="" timeout>` containing the prompt, then a `<Redirect>` back with `timeout=1`. The empty `finishOnKey` makes `#` a key like any other. |
| `listen` | `<Gather input="speech dtmf" finishOnKey="" speechTimeout="auto" hints>` with the node's phrases as hints |
| `pause` | `<Pause length>` |
| `hangup` | `<Hangup/>` |
| `outcome` | nothing (the platform derives it from the events) |

An assistant-written `say` node is spoken from the text the platform composed before the call, or its fallback. Twilio recognizes speech itself; Checkstack never transcribes it again. Twilio has no limit for how long an answer may be, so a listen node's "listen up to" value is not enforced.

In an assistant-mode listen node the webhook runs the shared `understandSpeech` (from `@checkstack/voice-backend-api`) on the transcript Twilio reports: the node's own phrases are matched first, and `host.respond` is called only when none fits, so a plain "yes" costs no AI request (a guard test fails when a provider calls the assistant any other way). `twilio.contract.it.test.ts` drives this through the stub: Twilio's speech webhook, then the platform's assistant, then the node's spoken answer, on two pods; it covers an intent the assistant picks, a spoken answer that is read back, a phrase that never reaches the assistant, an intent the node does not offer, a failing assistant and no connection chosen.

## Tests

| File | What it covers |
|------|----------------|
| `twiml.test.ts` | Exact TwiML for every node kind. |
| `signature.test.ts` | Valid, tampered, wrong URL, port spellings, Twilio's test vector. |
| `webhook.test.ts` | Full calls, replays, duplicates, concurrency, status mapping, assistant replies, phrases matched before the assistant. |
| `provider.test.ts` | REST calls against a local Twilio stub. |
| `twilio.contract.it.test.ts` | Integration lane: a stub plays Twilio against two pods and the real voice backend through to an acknowledged notification. |
| `twilio.smoke.it.test.ts` | Real Twilio account; skipped unless the `TWILIO_*` variables are set. |

To run the smoke test against your account:

```bash
TWILIO_ACCOUNT_SID=AC... TWILIO_AUTH_TOKEN=... \
TWILIO_FROM_NUMBER=+14155550100 TWILIO_TO_NUMBER=+491512345678 \
bun test plugins/voice-twilio-backend/src/twilio.smoke.it.test.ts
```

Add `TWILIO_PUBLIC_BASE_URL=https://<tunnel>` (for example from `ngrok http 8787`; port `TWILIO_SMOKE_PORT`, default 8787) to also run the interactive test: it calls `TWILIO_TO_NUMBER`, reads an alert and passes when you press 1. The `Twilio smoke test` workflow runs the same file on demand when the repository secrets are set.
