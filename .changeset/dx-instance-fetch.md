---
"@checkstack/backend-api": major
"@checkstack/backend": patch
"@checkstack/test-utils-backend": major
---

SECURITY: a Checkstack service token can no longer leave the instance.

`coreServices.fetch.fetch(url)` added the plugin's service token, which grants full access, to a request to any host, and the documentation recommended it for external APIs. No shipped plugin used it. The member is gone, and every client that carries a credential (plugin, application and user clients) now refuses another host and does not follow a redirect to one.

BREAKING CHANGES:
- `@checkstack/backend-api`: `Fetch` has no `fetch(url)` any more. Call an external API with `outboundNetworkRef` from `@checkstack/outbound-proxy-backend-api`, and a URL a user typed with the guarded fetch. `forPlugin(pluginId)` is unchanged.
- `@checkstack/backend-api`: `AuthService.getCredentials()` is removed. Use the typed `clients` of `registerInit`.
- `@checkstack/test-utils-backend`: `createMockFetch()` has no `fetch` member.
