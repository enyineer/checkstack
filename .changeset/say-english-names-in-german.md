---
"@checkstack/speech-neural-backend": patch
"@checkstack/voice-common": patch
"@checkstack/voice-backend-api": patch
---

German calls say English names such as "Schwifty", "Website" or "Network"
clearly. The voice used to speak the language marks around such words ("en
Schwifty de") and sounds it never learned. Stored audio of these voices is
rendered again on its own. The waiting phrases no longer contain "Mhm" or "Hm",
which a voice spells out letter by letter.
