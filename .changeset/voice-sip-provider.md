---
"@checkstack/voice-sip-backend": minor
"@checkstack/test-utils-backend": minor
---

Add the direct-SIP voice provider.

`@checkstack/voice-sip-backend` dials over a SIP trunk itself (UDP or TCP, optional REGISTER, MD5 and SHA-256 digest, CANCEL on no answer, BYE both ways, re-INVITE and OPTIONS handling), streams TTS audio as paced G.711 (PCMU or PCMA) over RTP with symmetric-RTP latching, and recognises keypad presses from RFC 4733 telephone-event and SIP INFO, with barge-in. It implements `VoiceProvider` and runs the call flow in-process through the voice platform's interpreter, reporting `ringing`, `answered`, `digits`, `timeout`, `busy`, `no_answer`, `failed` and `completed` events. `test()` probes the trunk with SIP OPTIONS or places a short test call.

`@checkstack/test-utils-backend` gains an `asterisk` protocol-test service (`itServices.asterisk`) used for the real-protocol SIP tests.
