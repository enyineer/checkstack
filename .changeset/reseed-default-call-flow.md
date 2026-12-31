---
"@checkstack/voice-backend": patch
---

Update the default call flow that installations actually use. It still said "press 2 to decline", which only records the answer and alerts nobody else. It now says "press 2 to escalate to the next person", and the call ends when nobody presses a key.

The upgrade changes the default flow only if nobody changed its texts, keys or steps. A flow you edited stays as it is.
