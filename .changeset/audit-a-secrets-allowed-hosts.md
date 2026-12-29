---
"@checkstack/healthcheck-backend-api": minor
"@checkstack/healthcheck-execution": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-browser-backend": minor
"@checkstack/healthcheck-http-backend": minor
"@checkstack/healthcheck-imap-backend": minor
"@checkstack/healthcheck-jenkins-backend": minor
"@checkstack/healthcheck-ldap-backend": minor
"@checkstack/healthcheck-mail-roundtrip-backend": minor
"@checkstack/healthcheck-mqtt-backend": minor
"@checkstack/healthcheck-mysql-backend": minor
"@checkstack/healthcheck-pop3-backend": minor
"@checkstack/healthcheck-postgres-backend": minor
"@checkstack/healthcheck-rcon-backend": minor
"@checkstack/healthcheck-redis-backend": minor
"@checkstack/healthcheck-smtp-backend": minor
"@checkstack/healthcheck-snmp-backend": minor
"@checkstack/healthcheck-ssh-backend": minor
"@checkstack/healthcheck-websocket-backend": minor
---

Checks with credentials can be limited to the hosts you choose. The new **Allowed hosts** setting lists the only hosts a check may connect to, for example `api.example.com` or `*.example.com`. In a browser check it lists the hosts the browser may open pages from, redirects, clicks and new tabs included.

The list is required when a check has credentials and an environment or system field decides its host, because whoever can edit those fields would otherwise decide which server gets the credentials. Such a check cannot be created, edited or tested until you fill it in. Checks you already have keep running, and GitOps keeps syncing unchanged manifests.
