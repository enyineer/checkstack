---
"@checkstack/logstream-backend": minor
"@checkstack/metricstream-backend": minor
"@checkstack/tracestream-backend": minor
"@checkstack/collector-hardware-backend": minor
"@checkstack/healthcheck-container-backend": minor
"@checkstack/healthcheck-dns-backend": minor
"@checkstack/healthcheck-grpc-backend": minor
"@checkstack/healthcheck-jenkins-backend": minor
"@checkstack/healthcheck-ping-backend": minor
"@checkstack/healthcheck-rcon-backend": minor
"@checkstack/healthcheck-redis-backend": minor
"@checkstack/healthcheck-script-backend": minor
"@checkstack/healthcheck-snmp-backend": minor
"@checkstack/healthcheck-ssh-backend": minor
"@checkstack/healthcheck-tcp-backend": minor
---

Each collector declares its result contract (assertable fields, default rules): sentence-case labels, kinds and units for every result field the rule editor and the AI tools offer, plus default rules for a new check where one makes sense (for example exit code equals 0 for SSH and scripts, gRPC status equals SERVING, and degraded-severity usage thresholds for hardware and container stats).
