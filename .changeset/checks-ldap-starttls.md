---
"@checkstack/healthcheck-ldap-backend": patch
---

An LDAP check no longer hangs or keeps the connection open when the server stops answering during StartTLS. It fails at the check's timeout.
