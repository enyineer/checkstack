---
title: "Settings descriptors"
description: "How a plugin contributes a settings page or section once, for the Settings UI, the command palette and the findSettings agent tool."
---

Settings live under `/settings` in three groups: Personal (every signed-in user), Organization (admins and team managers) and Platform (instance operators). A plugin describes its settings page ONCE as data in its `*-common` package. The same descriptor drives the Settings navigation, the command palette's "Settings" results, the `command.findSettings` agent tool and the RLAC audit in `bun run check:manage-capabilities`.

## Define a page

Put the descriptor in `<plugin>-common/src/settings.ts` and export it:

```ts
import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { secretsAccess, secretsResourceTypes } from "./access";
import { secretsContract } from "./rpc-contract";

export const secretsSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "secrets", // served at /settings/secrets
  group: "organization",
  label: "Secrets",
  description: "One list for health checks, automations, integrations and GitOps.",
  iconName: "KeyRound",
  keywords: ["vault", "credentials", "rotate"],
  order: 3,
  sections: [
    {
      id: "list", // deep link /settings/secrets/list
      label: "Secrets",
      gate: {
        procedure: secretsContract.listSecrets,
        accessRule: secretsAccess.secret.read,
        manageCapability: { objectType: secretsResourceTypes.secret },
      },
      fields: [{ id: "rotate-every-days", label: "Rotate every (days)" }],
      aiTools: ["secrets.listSecrets", "secrets.updateSecretPolicy"],
    },
  ],
});
```

`defineSettingsPage` validates at module load: kebab-case ids, unique section and field ids, at least one gate clause per section, no sub-route that collides with a section id, and `aiTools` in `<pluginId>.<procedure>` form.

Another plugin can add a section to an existing page with `defineSettingsSection({ pageId, pluginId, section })`.

## Gates

A section is visible when ANY clause of its gate passes (`evaluateSettingsGate`):

| Clause | Visible when |
| --- | --- |
| `procedure` | The caller may call this contract procedure (derived from its `access` and `instanceAccess`, the preferred form) |
| `accessRule` / `anyAccessRule` | The caller holds the global rule |
| `manageCapability` | The caller can create or manage the type through a team grant |
| `requiresAuth` | Any signed-in user (personal pages) |
| `inAnyTeam` | The caller is a member of at least one team |
| `anonymous` | Everyone |

A page is visible when at least one of its sections is. The backend still authorizes every call; the gate only decides what is shown.

> [!IMPORTANT]
> A section gated on a `manage` rule of a team-scopable type MUST also declare a `procedure` gate or a matching `manageCapability`, or team-scoped managers never see it. `bun run check:manage-capabilities` audits every exported descriptor (`auditSettingsCapabilities`) and fails CI on a missing or mismatched capability.

## Register it

Register the page from the plugin's backend so the palette and agents can find it:

```ts
import { registerSearchProvider } from "@checkstack/command-backend";

registerSearchProvider({
  pluginMetadata,
  settings: { pages: [secretsSettingsPage] },
});
```

The command registry resolves pages per caller: `command.search` appends `type: "setting"` results (category "Settings", subtitle = breadcrumb, route = deep link) and `command.findSettings` returns the visible pages, sections, deep links and `aiTools`, so an agent can answer "where do I change X" and then call the right tool.

## Deep links and search

`resolveSettingsPath({ page, section?, subRoute?, field? })` builds `/settings/<page>[/<section>][#field-<id>]`. Field ids also become the anchor the UI scrolls to. `searchSettings` ranks label matches above keywords, fields and descriptions, matches every word as a prefix and ignores case and diacritics. To derive fields from a zod config schema, use `settingsFieldsFromSchema({ schema })`, which reads each property's title.
