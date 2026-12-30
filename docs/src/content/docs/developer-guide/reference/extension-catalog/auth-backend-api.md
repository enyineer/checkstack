---
title: "Extension catalog: auth-backend-api"
description: "Slots and extension points defined by the auth-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/auth-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `auth.applicationUsage`

Report what runs as an API application, so it is shown before one is deleted.

- Export: `applicationUsageExtensionPoint` from `@checkstack/auth-backend-api`
- Defined in: `core/auth-backend-api/src/index.ts`
- Interface: `ApplicationUsageExtensionPoint`

Interface (`ApplicationUsageExtensionPoint`):

```ts
register(contributor: ApplicationUsageContributor): void;
```

Usage:

```ts
import { applicationUsageExtensionPoint } from "@checkstack/auth-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(applicationUsageExtensionPoint).register(contributor); // contributor: ApplicationUsageContributor
```

### `auth.linkCodeChannel`

Contribute the "deliver a link code to a user's confirmed channel" implementation (notification-backend does).

- Export: `linkCodeChannelExtensionPoint` from `@checkstack/auth-backend-api`
- Defined in: `core/auth-backend-api/src/index.ts`
- Interface: `LinkCodeChannelExtensionPoint`

Interface (`LinkCodeChannelExtensionPoint`):

```ts
register(provider: LinkCodeChannelProvider): void;
```

Usage:

```ts
import { linkCodeChannelExtensionPoint } from "@checkstack/auth-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(linkCodeChannelExtensionPoint).register(provider); // provider: LinkCodeChannelProvider
```

### `auth.strategy`

Contribute a sign-in method (email and password, an OAuth / OIDC provider, LDAP, SAML, a custom protocol). Register it from the plugin's `init`; the registration is buffered, so load order does not matter. A strategy plugin depends on this package only, never on `@checkstack/auth-backend`.

- Export: `authStrategyExtensionPoint` from `@checkstack/auth-backend-api`
- Defined in: `core/auth-backend-api/src/index.ts`
- Interface: `AuthStrategyExtensionPoint`

Interface (`AuthStrategyExtensionPoint`):

```ts
register<TConfig>(strategy: AuthStrategy<TConfig>): void;
```

Usage:

```ts
import { authStrategyExtensionPoint } from "@checkstack/auth-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(authStrategyExtensionPoint).register(strategy); // strategy: AuthStrategy<TConfig>
```
