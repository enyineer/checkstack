---
title: "Direct SIP voice provider"
description: "How the voice-sip-backend plugin dials over a SIP trunk, plays TTS over RTP, decodes RFC 4733 DTMF, and reports CallEvents to the voice platform."
---

This page is for people who change the SIP provider. To write a voice provider of your own, read [Voice](/checkstack/developer-guide/backend/voice/).

`plugins/voice-sip-backend` is a voice provider that implements SIP and RTP itself: Checkstack dials a trunk, plays what the voice platform's TTS engine produces, and recognizes keypad presses. It depends only on `@checkstack/backend-api`, `@checkstack/common` and `@checkstack/voice-backend-api`, and registers itself through `voiceProviderExtensionPoint`. For the operator view see [Configure a SIP trunk](/checkstack/user-guide/guides/configure-a-sip-trunk/).

## Why an own implementation

The maintained JavaScript SIP libraries (SIP.js, JsSIP) speak SIP over WebSocket only, and the UDP/RTP stacks that exist are unmaintained or need native bindings. The provider needs a small UAC (outbound INVITE, digest, CANCEL, BYE, re-INVITE) plus G.711 and RFC 4733, which is a few hundred lines of pure TypeScript with zero native dependencies, runs on Bun's `node:dgram` and `node:net`, and can be tested against a real Asterisk.

## Layout

| Path | Responsibility |
|------|----------------|
| `src/sip/message.ts` | Parse and serialize SIP: header folding, compact names, multiple and comma-joined `Via`/`Route`/`Record-Route`, TCP framing. |
| `src/sip/digest.ts` | Digest authentication, MD5 and SHA-256, `qop=auth`. |
| `src/sip/sdp.ts` | Offer builder and answer parser (PCMU, PCMA, `telephone-event/8000`). |
| `src/sip/transport.ts`, `endpoint.ts` | UDP and TCP transports, dispatch, non-INVITE transactions with T1/T2 retransmission. |
| `src/sip/resolve.ts` | Candidate addresses of a provider: SRV (RFC 3263 and RFC 2782), else A/AAAA. |
| `src/sip/failover.ts` | Tries the candidates in order within the time budget. |
| `src/phone-number.ts` | Removes formatting from phone numbers put on the wire. |
| `src/sip/call.ts` | The outbound dialog: ring, 2xx and ACK, auth retry, CANCEL, BYE both ways, re-INVITE, OPTIONS and INFO. |
| `src/sip/register.ts`, `endpoint-pool.ts` | Optional REGISTER and the per-trunk shared endpoint. |
| `src/rtp/` | G.711 codecs, RTP packets, RFC 4733 decoder, the paced sender and symmetric-RTP receiver. |
| `src/outbound-call.ts` | `dial()` and `ActiveSipCall`: `say`, `gather` with barge-in, `pause`, `hangup`. |
| `src/flow-runner.ts` | Performs the platform interpreter's commands over an active call. |
| `src/provider.ts` | The `VoiceProvider` adapter. |

## Contract

```ts
const provider = createSipVoiceProvider({ pool, logger, answerPauseMs });
// provider.id === "sip" (stored as "voice-sip.sip"); provider.config is a Versioned over sipConfigSchema

await provider.placeCall({
  config,          // validated with sipConfigSchema; errors become a `failed` event
  request,         // PlaceCallRequest: callId, to, locale, compiled flow
  onEvent,         // CallEvent sink
  tts,             // TtsSynthesizer from the voice platform
  signal,          // abort: CANCEL while ringing, BYE once answered
});
```

The provider runs the flow in-process with `interpretCall` from `@checkstack/voice-backend-api` (given the `flowNodes` that `placeCall` receives) and `initialInterpreterState` from `@checkstack/voice-common`, so what to say and what each key does is decided by the platform's pure interpreter, which runs every node with its registered node type, and never re-implemented here. It emits these events:

| Event | When |
|-------|------|
| `ringing` | The trunk sent 180 or 183 (some PBXs answer without it). |
| `answered` | 200 OK received and ACKed, media negotiated. |
| `digits` | A key press, with the `stepId` of the keypress node that is waiting. |
| `timeout` | The keypress or listen node ended with no key press (and no speech), with its `stepId`. |
| `speech` | A listen node recorded and transcribed a spoken answer: `stepId`, `text`, `confidence`, and the assistant's `reply` in assistant mode. |
| `busy` | 486 or 600. |
| `no_answer` | Ring timeout (CANCEL sent), 480 or 408. |
| `failed` | Any other final status, authentication failure, no usable codec, invalid config, transport error. `detail` carries the reason. |
| `completed` | The call ended after being answered (flow finished or callee hung up). |

### Spoken answers

A `listen` node prompts, then records the caller. Keys always win: a digit during the prompt cuts it, and a digit while waiting or recording ends the listen with that key. The recording starts after the prompt and ends by simple **energy-based end-of-speech detection** (`src/rtp/vad.ts`, pure and clock-free):

- it learns the line's noise floor from quiet frames and calls a frame loud above 3 times that floor (never below an RMS of 300);
- speech starts after 3 loud frames in a row (a click is ignored), and a 300 ms pre-roll keeps a soft first syllable;
- it ends after 900 ms of quiet, at the node's **listen up to** seconds, or, when the far end stops sending audio (silence suppression), by the same wall-clock limits;
- when the speech engine listens along and reports that the sentence is finished, 500 ms of quiet are enough. A judgement about an earlier pause is ignored;
- nobody speaking within the node's wait ends it as a `timeout`.

Received RTP is decoded from G.711 to 16-bit PCM at 8 kHz (a short run of lost packets is bridged with silence) and handed to the platform's speech to text through `placeCall`'s `stt`, with the node's phrases as hints. The recognition is opened with `stt.openStream` when the caller starts to speak and fed while they speak; if the trunk stops sending packets for 200 ms, it is fed silence so that it still hears the pause (see [live recognition](/checkstack/developer-guide/backend/speech-providers/#live-recognition)). `understandSpeech` (phrase matcher first, the assistant only in assistant mode) decides the `reply`. When speech recognition is not ready (`stt.available()` is false), the node is answered by key press like a keypress node and nothing is recorded.

### While the answer is worked out

After the recording ends the call plays the thinking sound (`ActiveSipCall.think`): looped on the RTP stream from 500 ms after the caller's last word (at least 200 ms after the recording ended, which end-of-speech detection reaches 500 to 900 ms after it), faded out over 60 ms when the first piece of the reply is synthesized. A key or the hang-up ends it at once, and a key wins over the answer. The sound is outbound only, and the next recording starts after it ended.

## Server selection and failover

`resolveSipCandidates` returns at most four `{ address, family, port }` entries. An IP literal is used as is, and a port other than 5060 disables SRV. A single SRV target of `.` means the service is not offered. Typed and resolved addresses in the link-local or cloud metadata ranges are refused. Private addresses are allowed.

`connectTrunk` runs one attempt per candidate. With T1 = 500 ms, a candidate that has others behind it gets 8 x T1 (4 s) to connect and send a first answer; the last one gets what is left of 32 x T1 (16 s), at least 4 s and at most 10 s. The next candidate is tried when nothing at all was heard (a DNS or connect failure, or no response to the first REGISTER, INVITE or OPTIONS), and after `503 Service Unavailable` to a REGISTER, or to an INVITE with no provisional response other than `100`. Any other response ends the search, and a call that rang is never placed again. A late response to an abandoned INVITE is answered with `CANCEL`, or with `ACK` and `BYE`. Signaling, the local address, RTP and the registration all use the same candidate, while SIP URIs keep the configured domain.

For a `423 Interval Too Brief`, `register.ts` repeats the `REGISTER` once with the `Min-Expires` value (at most 24 hours) and refreshes by the lifetime the registrar grants.

## Speech on a call

The platform passes `placeCall` a synthesizer made by `createCallSpeech`, and calls `placeCall` once its speech is ready (after 15 seconds at the latest). See [Text to speech](/checkstack/developer-guide/backend/voice/#text-to-speech). The provider waits 200 ms after the answer for the audio path to open, and `runFlow` plays every sentence piece by piece.

## Media

- 20 ms G.711 frames (160 samples), one RTP packet per frame, continuous: prompt audio when something plays, comfort silence otherwise. Sequence, timestamp and SSRC follow RFC 3550.
- TTS audio arrives as 8 kHz 16-bit PCM or G.711 mu-law and is encoded to the negotiated law (PCMU or PCMA).
- Only the other side of the call is listened to: packets are taken from the address the SDP names and from the address of the trunk, and everything else is dropped before it is read.
- Symmetric RTP: within those two addresses the session answers to wherever the media actually comes from, so a wrong port or a private address in the SDP does not break audio. Once a stream is known, another one from the same address on another port is ignored until the SDP changes.
- An SDP whose port is not a number from 0 to 65535 is not usable: the call ends as `failed`, and in a running call the change is ignored.
- DTMF is decoded from RFC 4733 packets (events are identified by RTP timestamp, so triple-sent end packets and lost end packets are handled) and from SIP INFO (`application/dtmf-relay` and `application/dtmf`). In-band tones are ignored.
- Barge-in: a key press during a keypress prompt stops the prompt immediately.

## State and scale

> [!NOTE]
> The RTP socket, the SIP dialog and the shared endpoint are pod-local bookkeeping for the lifetime of one call. They are not reactive state and live in no table, so there is nothing to register with `declareNonReactiveState` (which is table-based). Everything durable (the call record and its outcome) is derived by the voice platform from the CallEvents. A pod that dies loses the sockets of its calls; the trunk hangs those up on its own timers.

Placing the same `callId` twice on one pod is a no-op. Cross-pod idempotency belongs to the platform's queue job. Every pod that may place calls needs the firewall and port range described in the admin guide.

## Testing

- Unit tests cover codecs, RTP, RFC 4733, parsing, digest (RFC 2617 and RFC 7616 vectors), SDP, config, and the full call state machine against an in-process scripted trunk (`src/test-support/fake-trunk.ts`).
- `src/rtp/vad.test.ts` drives the end-of-speech detector with synthetic audio (voiced bursts, line noise, clicks, pauses, a long monologue, silence suppression) and a fake clock.
- `src/asterisk.it.test.ts` runs against a real Asterisk 24 from `docker-compose-it.yml` (see [Real-protocol integration tests](/checkstack/developer-guide/testing/real-protocol-tests/)): digest auth, RFC 4733 and SIP INFO DTMF, audio recorded by the far end and downloaded over ARI, BYE both ways, CANCEL, 486, TCP, REGISTER, and the provider adapter end to end. For spoken answers Asterisk plays a recorded WAV phrase ("Yes, I will take it.", `test-fixtures/it/asterisk/sounds`) into the call; the suite records it from the real RTP stream, checks the end-of-speech detection, and asserts the `speech` event and the acknowledge outcome. The speech engine in that suite is a fake that still receives the real recording (this plugin cannot import the whisper engine); the real whisper engine is covered by `voice-backend`'s `whisper-engine.real.test.ts`, and `IT_SAVE_CAPTURE=<file>` keeps Asterisk's recording so it can be transcribed with real whisper.

```bash
bun run it:up
bun run test:it:protocols plugins/voice-sip-backend
```
