---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
---

The Access checker gives advice that fits who is asked about. Guests cannot hold roles, so for a guest it says to turn the capability on under Guest access (naming the guest goal that includes it) or that it is not guest-safe; roles are told to add the capability to themselves; users and applications are told to give a role that includes it, naming the preset at its level. Summaries use capability names ("Guest access does not include View incidents") instead of raw rule ids; the ids move to an additive `advanced` field on sources, blockers and options, shown under Advanced.
