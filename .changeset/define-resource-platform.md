---
"@checkstack/common": major
"@checkstack/backend-api": major
---

Declare a team-scopable resource once with `defineResource` and register it with `env.registerResource`.

`defineResource(pluginMetadata, noun, { label, levels: { read, operate?, manage } })` returns the rules (`rules`, `allRules`) and a branded `ResourceType` (`type`) that equals `<pluginId>.<noun>` by construction. `defineAccessRule` declares a rule that guards no team-scopable object, and `flattenAccessRules` collects the rules of a plain record. In the backend, `env.registerResource(resource, { inherits? })` registers the rules, the resolver (the read rule id is derived) and the inheritance edge together through the returned `provide({ resolver, links })` / `linksChanged()` handle. When a plugin declares no capability for a resource's rules, `<noun>View/Operate/Manage` capabilities are derived; claiming only some of a resource's rules fails the boot.

Rule ids, resource type strings and capability ids are unchanged, so stored roles and `relation_tuple` grants keep working and no data migration is needed.

BREAKING CHANGES:
- `accessPair`, `access`, `resourceType`, `AccessLevelConfig` are removed from `@checkstack/common`. Use `defineResource` for a resource (`.rules`, `.type`) and `defineAccessRule` for a single rule.
- The `isDefault` field is removed from `AccessRule`. It was inert since 1.0; declare a `view` capability to put a rule in Viewer.
- `ResourceResolverRegistry.register` and `ResourceInheritanceEdge.childType` accept only the branded `ResourceType` returned by `defineResource(...).type`. Register resolvers and inheritance through `env.registerResource` instead of calling the registry directly.
