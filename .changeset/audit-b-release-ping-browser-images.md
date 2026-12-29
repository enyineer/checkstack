---
"@checkstack/healthcheck-ping-backend": patch
---

Ping checks work in the `checkstack-browser` and `checkstack-satellite-browser` images. These images had no `ping` program, so every ping check there reported 100% packet loss. They now include it, and it also runs in containers that drop all capabilities. Every image is tested with a real ping before a release.
