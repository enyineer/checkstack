---
"create-checkstack-plugin": patch
---

The local-registry integration harness pins Verdaccio 7.1.3 and authenticates
with a real throwaway registry user instead of a fake token, which Verdaccio 7
rejects on every request.
