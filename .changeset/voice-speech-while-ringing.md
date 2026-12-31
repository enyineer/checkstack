---
"@checkstack/voice-backend-api": minor
"@checkstack/voice-backend": patch
"@checkstack/voice-sip-backend": patch
---

Calls on which Checkstack speaks no longer start with several seconds of silence. Everything a call can say is prepared first and the phone is dialed once it is ready. Fixed sentences are stored and prepared only once, with every voice including your own speech server, until their text, the voice or a pronunciation changes, so only the part about the alert takes time. Texts the assistant writes are finished before the call too; only its answers to what the person says are created during the call. A call waits 15 seconds at most; if its first sentence is still not ready at pickup, a short fixed line is heard first. The sentence a caller is waiting for has priority over speech prepared ahead. Provider authors can check for silence after pickup with `assertSpeaksAfterPickup` from `@checkstack/voice-backend-api/testing`.
