---
"@checkstack/dependency-common": minor
"@checkstack/dependency-backend": minor
"@checkstack/dependency-frontend": patch
---

Dependencies follow the team roles on BOTH of their systems (configuration edge with two parents). Reading needs a role on either system; creating, editing or deleting an edge needs the Editor role on both. `updateDependency` and `deleteDependency` authorize by dependency id (the `systemId` input stays, additive); `createDependency` also requires manage on the target system. Edges of private systems are hidden from callers without a team role. The editor and the map offer only systems you can change, and edges you cannot change on both ends are read-only. Adds `dependencyResourceTypes`.
