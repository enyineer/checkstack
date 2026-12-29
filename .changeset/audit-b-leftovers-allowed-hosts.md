---
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-backend-api": patch
---

The list of allowed hosts is asked for in the right cases: a GitOps sync of an unchanged manifest with a secret written into it is accepted again, and a template with a dollar sign in front of it counts as a templated host.
