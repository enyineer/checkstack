---
title: "Extension catalog: auth"
description: "Slots and extension points defined by the auth plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/auth-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `auth.sign-in-method`

Renders the interaction of a sign-in method whose client flow is `custom` (a passkey prompt, a device-code screen, an OTP step, ...). The strategy's backend declares `clientFlow: { type: "custom", slot: "<pluginId>.<name>" }` and its frontend plugin fills this slot with a component that renders only when `context.slotId` is its own. The login page owns the chrome (title, back button); the filler owns the body and finishes by navigating to `returnPath`.

- Export: `SignInMethodSlot` from `@checkstack/auth-common`
- Defined in: `core/auth-common/src/slots.ts`
- Context: `SignInMethodContext`

Context (`SignInMethodContext`):

```ts
/** The `slot` id of the strategy's `custom` client flow. A filler renders only its own. */
slotId: string;
/** The sign-in method's id and name. */
strategyId: string;
label: string;
/** The `target` of the flow, when the strategy declared one. */
target?: string;
/** Where to land after a successful sign-in (already validated, same-origin). */
returnPath: string;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { SignInMethodSlot } from "@checkstack/auth-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(SignInMethodSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: SignInMethodContext
});
```

### `auth.team-detail.sections`

Sections other plugins add to a team's page under Settings &gt; Teams and access, below its members (e.g. the team's notification channels). Each section gates and loads its own data and renders nothing when the caller may not see it; the team page stays ignorant of the contributors.

- Export: `TeamDetailSectionsSlot` from `@checkstack/auth-common`
- Defined in: `core/auth-common/src/slots.ts`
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
import { extensionScope } from "@checkstack/frontend-api";
import { TeamDetailSectionsSlot } from "@checkstack/auth-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(TeamDetailSectionsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: TeamDetailSectionContext
});
```
