---
title: "Extension catalog: updates-backend-api"
description: "Slots and extension points defined by the updates-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/updates-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `updates.upgradeNotice`

Tell administrators what an upgrade changed. The updates plugin shows the entries that apply once after the upgrade, and keeps them on Settings &gt; Platform &gt; Updates. Data migrations need no entry: they are automatic.

- Export: `upgradeNoticeExtensionPoint` from `@checkstack/updates-backend-api`
- Defined in: `core/updates-backend-api/src/index.ts`
- Interface: `UpgradeNoticeExtensionPoint`

Interface (`UpgradeNoticeExtensionPoint`):

```ts
register(notice: UpgradeNotice): void;
```

Usage:

```ts
import { upgradeNoticeExtensionPoint } from "@checkstack/updates-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(upgradeNoticeExtensionPoint).register(notice); // notice: UpgradeNotice
```
