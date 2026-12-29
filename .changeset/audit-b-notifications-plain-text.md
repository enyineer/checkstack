---
"@checkstack/notification-backend-api": patch
---

Phone calls, Pushover, Gotify, Backstage and digests keep text in angle brackets.

A message such as `connect to <timeout>` or `1 < 2 and 3 > 2` arrived with the part between the brackets missing.
