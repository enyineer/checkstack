---
"@checkstack/slo-frontend": patch
---

SLO detail route honours team grants (`manageCapability`); the system lookup is gated on `getSystem` and unreadable systems show as "A system you can't see".
