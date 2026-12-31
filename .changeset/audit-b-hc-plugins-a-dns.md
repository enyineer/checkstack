---
"@checkstack/healthcheck-dns-backend": patch
---

DNS checks use the name server of the item, and a slow name server no longer stops the server.

- The **Name server** of a DNS lookup item is used, also for the DNSSEC question. It was ignored before.
- A name server can be given by name as well as by address. Its IPv4 address is used when it has one. When its name cannot be looked up, the check fails with that reason.
- A name server whose own lookup fails after the time limit no longer ends the Checkstack process.
