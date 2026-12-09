---
"@checkstack/common": minor
"@checkstack/backend-api": minor
---

Team roles gain Responder (read and operate) between Viewer and Editor, and Owner is an Editor that may also share. `@checkstack/common` exports the pure access engine (`evaluateAccess`, `teamRolesSatisfying`, `TEAM_ROLES`, `isPrivateObject`, `inheritedRoleSatisfies`); `TeamAccessAction` is now `read | operate | manage` and an `operate` rule is checked at `operate` instead of being treated as `manage`. `instanceAccess` modes (`parentScope`, `typeScoped`, `create.parent`) and `objectRef.action` accept the new levels, and `objectRef` accepts `share`.

`@checkstack/backend-api` adds the inheritance extension point `resourceResolverRegistry.inheritance` (`ResourceInheritanceRegistry`, `ResourceInheritanceEdge`): a domain plugin registers `{ childType, parentType, kind, parentsOf, childrenOf }` so its type follows a team's role on its systems, and calls `linksChanged` after link changes. `AuthService.check`, `listAccessibleObjectIds` and `hasAnyTypeGrant` accept `operate`.

BREAKING CHANGES (type level only):
- `TeamAccessAction` gains `operate`. Code that switched exhaustively over `"read" | "manage"` must handle it.
