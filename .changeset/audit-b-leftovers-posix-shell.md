---
"@checkstack/automation-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/integration-script-backend": patch
---

The assistant writes shell scripts for POSIX `sh`, the shell that runs them, instead of bash. Its example scripts now also run in images whose `sh` does not know `pipefail`.
