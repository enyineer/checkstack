---
"@checkstack/healthcheck-ping-backend": patch
---

On macOS the ping check now passes the reply wait to `ping -W` in milliseconds (it is milliseconds there, seconds on Linux). Previously the configured timeout in seconds was passed as milliseconds, so a remote host slower than a few milliseconds was reported as 100% packet loss.
