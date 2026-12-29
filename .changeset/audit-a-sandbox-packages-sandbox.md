---
"@checkstack/backend-api": minor
---

Script sandbox:

- With an egress allowlist or the metadata block on a rootless host, the sandbox setup no longer reads any file that the script can write to.
- When the sandbox policy cannot be read (or a satellite has not received one yet), a host that cannot enforce the sandbox now refuses the script. Before, it ran the script with whatever protection was left.
- A timeout, too much output and the end of a run now stop every program the script started, also on hosts without namespaces.
- Host names resolve in the rootless egress sandbox on Docker Compose networks and on hosts with a local stub resolver, so browser checks work there. With an allowlist, add `10.0.2.3/32` if scripts must resolve names on such a host.
