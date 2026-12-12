---
"@checkstack/ai-backend": patch
"@checkstack/backend-api": patch
---

Docs now match the code, and the AI docs index reflects them: the GitOps pages list the registered kinds (Environment, Group and Automation, no `View`) and no longer claim webhook-triggered sync; the script sandbox page names `fail` as the default `onUnavailable`, describes the metadata block as a default-on toggle and lists every rootless egress host requirement; the Docker, Docker Compose and Kubernetes installation guides carry the seccomp profile and `/proc` unmask the sandbox needs; the first health check guide quotes the real default thresholds (degraded after 2 failed runs, unhealthy after 5); the status page and AI propose/apply pages describe the one status rule and readable confirm cards.

The sandbox no longer offers the rootless egress path on a host without `/dev/net/tun` (Docker's default), so an allow-listed script run reports the unenforceable layer instead of failing at spawn.
