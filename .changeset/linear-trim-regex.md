---
"@checkstack/healthcheck-ssh-backend": patch
"@checkstack/notification-smtp-backend": patch
---

Trim SSH host-key fingerprint padding and Message-ID domain dots in linear time instead of with backtracking regular expressions on user input (CodeQL polynomial ReDoS).
