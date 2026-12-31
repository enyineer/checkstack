---
"@checkstack/healthcheck-dns-backend": minor
---

DNS lookups support SOA, SRV, CAA and PTR records (an IP address is turned into its reverse name) and can report the resolver's DNSSEC `AD` flag as `dnssecValidated`. A new Nameserver consistency item asks every authoritative nameserver of a zone and reports `consistent`, `distinctAnswers` and the per-nameserver values. Adds the `dns-packet` dependency (MIT).
