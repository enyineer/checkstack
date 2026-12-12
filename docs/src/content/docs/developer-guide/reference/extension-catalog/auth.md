---
title: "Extension catalog: auth"
description: "Slots and extension points defined by the auth plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/auth-backend`, `@checkstack/auth-frontend`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `plugin.auth.team-detail.sections`

Sections other plugins add to a team's page under Settings &gt; Teams and access, below its members (e.g. the team's notification channels). Each section gates and loads its own data and renders nothing when the caller may not see it; the team page stays ignorant of the contributors.

- Export: `TeamDetailSectionsSlot` from `@checkstack/auth-frontend`
- Defined in: `core/auth-frontend/src/slots.ts`
- Context: `TeamDetailSectionContext`

Context (`TeamDetailSectionContext`):

```ts
teamId: string;
teamName: string;
/** The caller manages this team (or manages every team). */
canManageThisTeam: boolean;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { TeamDetailSectionsSlot } from "@checkstack/auth-frontend";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(TeamDetailSectionsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: TeamDetailSectionContext
});
```

## Backend extension points

### `auth.linkCodeChannel`

Contribute the "deliver a link code to a user's confirmed channel" implementation (notification-backend does).

- Export: `linkCodeChannelExtensionPoint` from `@checkstack/auth-backend`
- Defined in: `core/auth-backend/src/link-code-channels.ts`
- Interface: `LinkCodeChannelExtensionPoint`

Interface (`LinkCodeChannelExtensionPoint`):

```ts
register(provider: LinkCodeChannelProvider): void;
```

Usage:

```ts
import { linkCodeChannelExtensionPoint } from "@checkstack/auth-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(linkCodeChannelExtensionPoint).register(/* provider: LinkCodeChannelProvider */);
```

### `auth.strategy`

Register an authentication strategy (credential, OAuth, SAML, ...) with the better-auth instance.

- Export: `authStrategyExtensionPoint` from `@checkstack/auth-backend`
- Defined in: `core/auth-backend/src/index.ts`
- Interface: `AuthStrategyExtensionPoint`

Interface (`AuthStrategyExtensionPoint`):

```ts
register(strategy: AuthStrategy<unknown>): void;
```

Usage:

```ts
import { authStrategyExtensionPoint } from "@checkstack/auth-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(authStrategyExtensionPoint).register(/* strategy: AuthStrategy<unknown> */);
```
