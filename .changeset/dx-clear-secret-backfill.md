---
"@checkstack/telemetry-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/secrets-backend": patch
---

Secrets of telemetry sources and GitOps providers that an earlier version stored in the clear (possible for a source or provider type that was installed at runtime) are moved into the secret store or encrypted at the start, and are never returned by a read. Nobody has to open or save them again. A telemetry source update that sends a blank secret keeps the stored one.

A source, provider or secret backend type whose config holds a secret below the top level is refused when it registers, in every container a schema can use.
