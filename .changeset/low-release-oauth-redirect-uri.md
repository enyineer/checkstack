---
"@checkstack/notification-backend": patch
---

Connecting a notification channel through a provider sign-in, such as Microsoft Teams, now works when `BASE_URL` ends with a slash. The redirect address sent to the provider is the one the setup guide shows.
