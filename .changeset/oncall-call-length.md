---
"@checkstack/voice-sip-backend": patch
---

The longest SIP call is now 12 minutes, because calls were already ended after 15. A longer stored value is shortened on upgrade.
