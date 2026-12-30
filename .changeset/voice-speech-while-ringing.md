---
"@checkstack/voice-backend-api": minor
"@checkstack/voice-backend": patch
"@checkstack/voice-sip-backend": patch
---

Calls on which Checkstack speaks no longer start with several seconds of silence. The first sentences are produced while the phone rings, a short fixed line is heard when they are not ready at pickup, and the confirmation after a key press is prepared while the question plays. Assistant-written texts are written while the phone rings instead of before dialing.
