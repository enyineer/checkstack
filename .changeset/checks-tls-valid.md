---
"@checkstack/healthcheck-tls-backend": patch
---

The TLS certificate item has two new results, `trusted` and `selfSigned`, so a rule can require a trusted certificate when "Reject untrusted certificates" is off. `valid` now stays true through the certificate's last day instead of turning false up to 24 hours early. Existing checks keep their results otherwise.
