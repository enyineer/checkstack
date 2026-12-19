---
"@checkstack/healthcheck-ssh-backend": patch
---

A command killed by a signal no longer reports exit code 0. The SSH client mapped the missing exit code to 0, so a killed command (for example by the OOM killer) looked like a success and passed the default `exitCode equals 0` rule. It now reports the shell convention `128 + signal number` (255 when the signal is unknown).
