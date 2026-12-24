---
"@checkstack/gitops-frontend": patch
"@checkstack/telemetry-frontend": patch
---

A system imported from Backstage says so, and linked streams are counted with a noun.

- The lock on an imported system reads "Imported from Backstage. Change it in Backstage." whatever the address of the Backstage app is. It did so only for a host whose name begins with "backstage"; on every other host the page said "Managed in Git" and sent people to a repository that does not exist. The badge in the systems list says the same as the page.
- The Logs, Metrics and Traces cards of a system read "1 stream, nothing unusual in the last 24 hours". They read "1, nothing unusual ...".
