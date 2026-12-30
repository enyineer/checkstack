---
"@checkstack/voice-sip-backend": minor
---

The SIP trunk provider finds your phone provider's servers through SRV records and moves on to the next server when one does not answer or is unavailable (`503`). Link-local and cloud metadata addresses are refused, also when typed in. Set the provider port to something other than 5060 to skip the SRV lookup.

It also removes spaces, slashes, brackets, dots and dashes from the caller number when dialing, signs in again with the time the provider asks for (`423 Interval Too Brief`), and explains a failed lookup or sign-in in plain words.
