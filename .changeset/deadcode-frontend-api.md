---
"@checkstack/frontend-api": major
---

Remove unused routing and mention-provider exports.

BREAKING CHANGES:
- `usePluginRoute` is removed. Use `resolveRoute(fooRoutes.routes.x, params)`.
- `registerMentionProvider` and `listMentionProviders` are no longer exported. Declare mentions with `mentions` on the plugin definition, which registers them through `registerMentionRoutes`.
