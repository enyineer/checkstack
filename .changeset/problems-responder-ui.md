---
"@checkstack/problems-frontend": minor
"@checkstack/problems-common": minor
"@checkstack/problems-backend": minor
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/triage-frontend": minor
---

Responder control on the problem page (assign, change, clear; gated by the `setProblemResponder` contract). With several open problems Home names the responder of the most severe one and adds "+N others" when other people handle the rest (`summarizeSystemResponders`, `responder.others`).
