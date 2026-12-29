---
"@checkstack/voice-sip-backend": patch
---

Harden calls over a SIP trunk.

- Audio and key presses are accepted only from the trunk and from the address the trunk names for the call. A trunk with a separate media server has to name that server's public address. It may be given as a host name.
- A call whose trunk answers with an invalid audio port ends as failed and no longer affects other calls. The same goes for a message over TCP that cannot be handled.
