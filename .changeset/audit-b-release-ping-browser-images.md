---
"@checkstack/healthcheck-ping-backend": patch
---

Ping checks work in the `checkstack-browser` and `checkstack-satellite-browser` images. These images had no `ping` program, so every ping check there reported 100% packet loss. They now include it, and it also runs in containers that drop all capabilities, if the container runtime allows unprivileged ICMP sockets. Docker does; the Kubernetes page of the documentation shows the setting for a pod. Every image is tested with a real ping before a release.
