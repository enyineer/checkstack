---
"@checkstack/healthcheck-frontend": patch
"@checkstack/healthcheck-backend": patch
---

A team that manages a system now sees "Create check" and "Quick start" on Health checks, "Add health check" on its system, and "Create health check" in the command palette. The backend already accepted their save (`createAndAssign` is authorized by managing the system); the entry points were gated on `createConfiguration` alone. All of them now use one `createHealthCheckGate`.
