---
"@checkstack/notification-backend-api": patch
---

Removing unsafe links from a notification text takes time in proportion to its length. A long text made of opening brackets used to take quadratic time and could keep the server busy.
