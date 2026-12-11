---
"@checkstack/notification-backend": patch
---

The channel sign-in callback, the client metadata URL and the OAuth return pages of delivery channels use `BASE_URL`, the public origin every deployment sets. They read the frontend build variable `VITE_API_BASE_URL`, which a backend pod does not have, so a Backstage sign-in client or a channel OAuth flow was sent to `http://localhost:3000` in production.
