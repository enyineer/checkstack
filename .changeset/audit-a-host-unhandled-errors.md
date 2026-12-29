---
"@checkstack/backend": patch
"@checkstack/backend-api": patch
"@checkstack/satellite": patch
---

One error that no code handled no longer stops all checks and notifications of an instance or a satellite. It is logged with its stack trace and counted in the metric `checkstack_process_unhandled_errors_total`. After a rejected promise or a broken connection the process keeps running. After any other error it shuts down in order and exits with code `1`, so a supervisor starts it again. Errors during the start still end the process.
