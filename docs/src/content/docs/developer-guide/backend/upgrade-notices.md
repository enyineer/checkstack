---
title: "Upgrade notices"
description: "Tell administrators once, in the app, what an upgrade of your plugin changed for their instance, with the exact fix when a person has to act."
---

An upgrade must not need a manual. Data, settings and ids are migrated by your code (see [Versioned configuration](/checkstack/developer-guide/backend/config-service/) and [Database migrations](/checkstack/developer-guide/backend/drizzle-schema/)). What is left are the few changes a person should know about: something behaves differently on purpose, or a system you do not control has to change. For those, contribute an upgrade notice. Administrators see one line after the upgrade, and the entries under **Settings > About this installation > Updates**, section **What changed**.

## Contribute an entry

```ts
import { upgradeNoticeExtensionPoint } from "@checkstack/updates-backend-api";

env.getExtensionPoint(upgradeNoticeExtensionPoint).register({
  id: "guests-see-nothing",
  since: "1.0.0",
  kind: "changed",
  label: "Visitors who are not signed in see nothing by default",
  body: "Published status pages keep working. Choose what else visitors may see.",
  link: { label: "Visitors", href: "/settings/access/guests" },
  applies: async () => (await countGuestCapabilities()) === 0,
});
```

- `since` is the release that made the change. An instance sees the entry when it upgrades across that release, and a new installation never does.
- `kind` is `changed` when there is nothing to do, and `action` when a person has to change something, usually in another system. The body of an `action` names the setting and the value.
- `applies` decides whether this instance is affected. It runs when the notice is shown, so keep it one cheap query. It receives `{ upgradedAt }`, when this instance first started the new release: leave data made after that out, because it was made with the new behavior.

Each administrator dismisses the line for themselves. An `action` that starts to apply later brings it back.

> [!IMPORTANT]
> An entry is not a replacement for a migration. If your code can make the change, make it.
