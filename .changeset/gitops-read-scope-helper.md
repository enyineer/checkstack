---
"@checkstack/backend-api": minor
---

Add `resolveCallerReadScope({ context, rule })`, the caller's read scope for one access rule (the same verdict as the `listFilter` middleware), for handlers that filter across several resource types. Add `runDeclaredProcedureEffects` / `runDeclaredEffects` and the `WriteCaller` type, so a shared write function called outside the RPC pipeline (GitOps) runs a procedure's declared `emits` and `deletes` exactly once; the RPC middleware uses the same routine.
