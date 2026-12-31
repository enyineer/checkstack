---
"@checkstack/voice-backend": patch
"@checkstack/voice-backend-api": patch
"@checkstack/voice-sip-backend": patch
"@checkstack/voice-twilio-backend": patch
---

A phone call confirms an acknowledgement only after it was stored. A failed store is retried, and otherwise the call says that the alert is still open.
