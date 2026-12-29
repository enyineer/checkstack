---
"@checkstack/collector-hardware-backend": patch
"@checkstack/healthcheck-backend-api": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/healthcheck-container-backend": patch
"@checkstack/healthcheck-imap-backend": patch
"@checkstack/healthcheck-snmp-backend": patch
---

Fix values that health checks measured wrongly.

- Hardware items (disk, memory, CPU) fail with the reason when the host gives no measurement, for example for a path that does not exist or a missing tool. They used to report 0 % usage, and such a run no longer lowers the average in the charts. A time span without any measurement shows no value instead of 0 (for every item that uses averages, rates or minimum/maximum values). Disk usage now also works on hosts whose `df` has no `-B` option.
- Container memory leaves out reclaimable page cache on hosts with cgroup v2 too, like `docker stats`.
- The IMAP mailbox item counts all matching messages, not only the latest 500, and finds recent mail on servers that store arrival times in a time zone behind UTC.
- SNMP interface traffic and error rates are correct for devices that answer slowly.
