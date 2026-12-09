---
title: "Capabilities and rule levels"
description: "How access rules imply each other by level and how plugins group rules into capabilities that admins grant, with presets and public-safe marking."
---

Access has two layers. **Rules** are the enforcement detail: a procedure declares `access: [rule]` and the RPC middleware checks it. **Capabilities** are what an admin grants: a titled, described bundle of rules that also says which other capabilities it needs. This page covers rule levels and implication, `defineCapabilities`, `requires`, `publicSafe` and the built-in presets.

## Rule levels and implication

A rule has one of three levels, ordered `read < operate < manage`:

| Level | Meaning |
|---|---|
| `read` | See things. |
| `operate` | Act on existing things without changing configuration: acknowledge, run now, pause, post an update, mute. |
| `manage` | Create, change, delete, change settings. |

A grant of a higher level of the same `<pluginId>.<resource>` implies every lower level. A role that holds only `incident.incident.manage` passes a procedure that requires `incident.incident.read` or `incident.incident.operate`. The wildcard `*` satisfies everything. Matching is always on the fully qualified id, never a bare id, so one plugin's grant never satisfies another plugin's identically named rule.

Every rule check goes through one function in `@checkstack/common`:

```ts
import { isRuleGranted } from "@checkstack/common";

// granted: the caller's qualified rule ids (possibly containing "*")
isRuleGranted({ granted: user.accessRules ?? [], rule: "incident.incident.read" });
isRuleGranted({ granted, rule: incidentAccess.incident.read }); // an AccessRule works too
```

Never write `rules.includes("*") || rules.includes(id)` by hand. The RPC middleware, the command palette, delegation checks, notification gates and `isAccessRuleSatisfied` (used by the frontend) all call `isRuleGranted`.

> [!NOTE]
> Team grants (per-resource viewer, editor, owner) only know `read` and `manage`. `teamActionForLevel` maps an `operate` rule to `manage` for team checks, which fails closed until a team Responder role exists.

## Defining capabilities

Declare capabilities in the owning plugin's `*-common` package next to its access rules. One definition serves the UI, the backend and AI agents.

```ts
export type CapabilityLevel = "view" | "operate" | "edit" | "admin";

export interface CapabilityInput<LocalKey extends string = string> {
  title: string;
  description: string;
  level: CapabilityLevel;
  rules: readonly AccessRule[];
  requires?: ReadonlyArray<CapabilityRef | LocalKey>;
  publicSafe?: boolean;
  scopedBy?: { type: string; via: string };
}

export function defineCapabilities<LocalKey extends string>(
  pluginMetadata: Pick<PluginMetadata, "pluginId">,
  definitions: Record<LocalKey, CapabilityInput<LocalKey>>,
): Record<LocalKey, CapabilityDefinition>;
```

A capability id is `<pluginId>.<key>` (for example `incident.respond`). The key may use letters, digits and hyphens and never contains a dot. Capability ids live in their own namespace and are never compared with rule ids (`<pluginId>.<resource>.<level>`).

```ts
export const incidentCapabilities = defineCapabilities(pluginMetadata, {
  view: {
    title: "View incidents",
    description: "See incidents, their updates and history.",
    level: "view",
    rules: [incidentAccess.incident.read],
    requires: [catalogCapabilities.viewSystems.ref],
    publicSafe: true,
  },
  respond: {
    title: "Respond to incidents",
    description: "Declare incidents, post updates and resolve them.",
    level: "operate",
    rules: [incidentAccess.incident.operate],
    requires: ["view"],
    scopedBy: { type: "catalog.system", via: "systemIds" },
  },
});
```

Register them from the backend plugin:

```ts
env.registerCapabilities(Object.values(incidentCapabilities));
```

A plugin can only register capabilities it owns. All loaded capabilities end up in one registry, which the auth plugin reads with `env.pluginManager.getAllCapabilities()`.

## The level ladder

Every capability sits on one level of a shared ladder, `view < operate < edit < admin`:

- `view` sees things.
- `operate` acts on existing things (acknowledge, run now, pause, post an update, mute).
- `edit` creates and changes configuration.
- `admin` deletes, publishes, grants and changes settings.

Plugins name capabilities in their own words, but a capability may only require capabilities of the same or a lower level.

## requires

`requires` is data. Granting a capability also grants everything it requires, transitively, across plugins. Use a local key for the same plugin and a `.ref` from another plugin's capabilities. A domain plugin may require domain or platform capabilities, never the reverse (the same direction rule as packages, see the dependency rules).

```ts
import { resolveCapabilityClosure, rulesForCapabilities } from "@checkstack/common";

// Capabilities in dependency order (dependencies first), deterministic.
const { capabilities, unknown } = resolveCapabilityClosure({
  ids: ["incident.respond"],
  registry, // CapabilityDefinition[] or Map<string, CapabilityDefinition>
});

// The union of qualified rule ids the closure grants, sorted.
const ruleIds = rulesForCapabilities({ ids: ["incident.respond"], registry });
```

## publicSafe

`publicSafe: true` marks the only capabilities the Anonymous role may hold. A public-safe capability must only require other public-safe capabilities, so a guest can never reach unsafe access through a requirement.

## Dashboard data sources declare their capabilities

A dashboard data source spec (`defineDashboardDataSourceSpec`) must declare `requiredCapabilities`: the capability ids a viewer needs for the source to return data, taken from the owning plugin's exports (`requiredCapabilities: [healthcheckCapabilities.viewStatus.id]`). There is no inference; `[]` means the source needs nothing. A public dashboard's panel is empty for a guest unless the Anonymous role holds these capabilities, and `dashboards.getPublicAccessGaps` reports the ones it lacks.

## Validation

`validateCapabilityRegistry({ capabilities })` returns every issue at once, each with a code, the capability id, a message and a fix: duplicate ids, missing title or description, unknown `requires`, cycles, a requirement on a higher level, a rule claimed by two capabilities and a public-safe capability requiring an unsafe one. Every rule must belong to exactly one capability.

```bash
bun run check:capabilities               # fails on registry issues only
bun run check:capabilities --report-only # print everything, always exit 0
bun run check:capabilities --strict      # also fail on rules in no capability
```

Until every plugin declares capabilities the default mode warns about unclaimed rules without failing. The check is not in the CI workflows yet.

## Personal state needs no capability

Procedures that read or write only the signed-in person's own state declare `access: []` together with `userType: "user"` and a `meta.ai` entry. Examples are the theme and UI preferences, dismissed tips, profile, personal sessions and personal access tokens, and `getMyAccessRules`. They have no capability because there is nothing to grant: the handler scopes the data to the caller and no one can reach another person's state through them.

```ts
getTheme: proc({
  ai: { effect: "read", description: "Get the current user's theme preference." },
  operationType: "query",
  userType: "user", // personal state: scoped to the caller in the handler
  access: [],       // deliberate: no capability, no rule
}).output(ThemeOutputSchema),
```

Use this only for personal state. Anything that reads or changes shared data, or another person's data, needs a rule that belongs to a capability. A procedure whose results the handler filters by the caller's own access (the command palette, `findSettings`) also declares `access: []`, because the filtering itself is the authorization.

## Presets

Presets are cumulative by level and are fixed. Plugins add to them by declaring capabilities at a level; a new plugin's `view` capability appears in Viewer without editing core.

| Preset | Contains |
|---|---|
| Viewer (`viewer`) | every `view` capability |
| Responder (`responder`) | Viewer plus every `operate` capability |
| Editor (`editor`) | Responder plus every `edit` capability |
| Admin (`admin`) | everything, stored as the wildcard `*` |

```ts
import { PRESET_ROLES, presetForLevel } from "@checkstack/common";

const responder = presetForLevel({ level: "operate", registry });
// { level: "operate", wildcard: false, capabilityIds: [...] }  (closure included)
```

`PRESET_ROLES` carries the ids, levels, titles and descriptions the role editor shows.
