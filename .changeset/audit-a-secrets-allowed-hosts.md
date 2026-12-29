---
"@checkstack/healthcheck-backend-api": minor
"@checkstack/healthcheck-execution": minor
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

Checks with credentials can be limited to the hosts you choose. The new **Allowed hosts** setting lists the only hosts a check may connect to, for example `api.example.com` or `*.example.com`. Fill it in when the address uses environment or system fields, because whoever can edit those fields otherwise decides which server gets the credentials. The list is empty by default, and existing checks run as before.
