---
"@checkstack/backend": minor
---

Adds coreServices.rpcClientAsUser: an RPC client that acts as a given user. Its short-lived token resolves live to a real user principal (roles, access rules, teams), so every call goes through normal access-rule and team enforcement, and fails closed.
