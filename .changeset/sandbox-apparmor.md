---
"@checkstack/backend-api": minor
"@checkstack/healthcheck-browser-backend": patch
"@checkstack/satellite-frontend": patch
---

Scripts and browser checks work on hosts with AppArmor (Ubuntu, Debian).

- Docker's default AppArmor profile denies the mounts the script sandbox makes, so every script run failed with "bwrap: Failed to make / slave: Permission denied". The compose files, the Kubernetes example, the installation guides and the start command of a new satellite now set `apparmor=unconfined`. It changes nothing on other hosts.
- Checkstack builds the sandbox once at startup instead of only checking whether namespaces can be created. If that fails, the log and the refused run say why and which setting is missing. With "Run the script anyway", scripts now run on such a host too; they failed before.

An installation that runs scripts on such a host needs the new line in its own compose file or start command.
