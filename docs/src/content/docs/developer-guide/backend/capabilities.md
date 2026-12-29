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
> Team roles use the same three levels: a Viewer may `read`, a Responder may also `operate`, an Editor or Owner may also `manage`. See [team roles and the actions they satisfy](/checkstack/developer-guide/backend/teams/#team-roles-and-the-actions-they-satisfy).

## Defining capabilities

Declare capabilities in the owning plugin's `*-common` package next to its access rules. One definition serves the UI, the backend and AI agents.

```ts
export type CapabilityLevel = "view" | "operate" | "edit" | "admin";

export interface CapabilityInput<LocalKey extends string = string> {
  title: Text;
  description: Text;
  level: CapabilityLevel;
  rules: readonly AccessRule[];
  requires?: ReadonlyArray<CapabilityRef | LocalKey>;
  publicSafe?: boolean;
  scopedBy?: { type: string; via: string };
}

export function defineCapabilities<LocalKey extends string>(options: {
  plugin: Pick<PluginMetadata, "pluginId" | "title">;
  capabilities: Record<LocalKey, CapabilityInput<LocalKey>>;
}): Record<LocalKey, CapabilityDefinition>;
```

### Display names come from plugin metadata

The group heading of a capability in the role editor, the Visitors page, the Access checker and every AI answer is the plugin's display name, unless the capability names its own `group`. Capabilities with the same heading share one group, whichever plugin they come from. Declare it once, in sentence case, as `title` on `definePluginMetadata` (for example `title: "Health checks"`, never a title-cased plugin id like "Healthcheck"). `defineCapabilities` copies it onto each capability as `pluginTitle` and `auth.getCapabilities` serves it, so the frontend keeps no label map. `bun run doctor` in your plugin (`bun run check:capabilities` in this repository) reports a plugin whose capabilities have no title.

Resource types follow the same rule: give the resource a `label` and a `labelPlural` (both are required) and `auth.getResourceKinds` returns both, so a team page reads "Health checks" instead of a raw `healthcheck` id.

```ts
defineResource({
  plugin: pluginMetadata,
  id: "healthcheck",
  label: "Health check",
  labelPlural: "Health checks",
  levels: { read: { description: "..." }, manage: { description: "..." } },
});
```

### Default capabilities for a resource

`env.registerResource({ resource })` derives capabilities for a resource when the plugin declares none for its rules: `<noun>View` (level `view`), `<noun>Operate` (only when the resource has an operate level) and `<noun>Manage` (level `edit`), each requiring the one before. Titles read "View/Operate/Manage <plural label>", and `publicSafe` follows the read level's `isPublic`. Declare your own capabilities when you need other grouping or titles. Claiming every rule of a resource keeps your capabilities and derives nothing. Claiming only SOME of a resource's rules is a boot error: claim all levels, or none.

A capability id is `<pluginId>.<key>` (for example `incident.respond`). The key may use letters, digits and hyphens and never contains a dot. Capability ids live in their own namespace and are never compared with rule ids (`<pluginId>.<resource>.<level>`).

```ts
export const incidentCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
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
  },
});
```

Register them from the backend plugin:

```ts
env.registerCapabilities(Object.values(incidentCapabilities));
```

A plugin can only register capabilities it owns. All loaded capabilities end up in one registry, which any plugin reads through `coreServices.capabilities` (`getAll()`).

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
bun run check:capabilities
```

The check fails on any registry issue, on a capability rule that no access rule defines, and on an access rule that belongs to no capability. This command belongs to the Checkstack repository. In your own plugin, `bun run doctor` checks your capabilities.

## Personal state needs no capability

Procedures that read or write only the signed-in person's own state declare `access: []` together with `userType: "user"` and a `meta.ai` entry. Examples are the theme and UI preferences, dismissed tips, profile, personal sessions and personal access tokens, and `getMyAccessRules`. They have no capability because there is nothing to grant: the handler scopes the data to the caller and no one can reach another person's state through them.

```ts
getTheme: proc({
  ai: { label: "Get theme", effect: "read", description: "Get the current user's theme preference." },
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

## Roles built from capabilities

A role stores capabilities, not a flat rule list. The effective rules of a role are the union of the rules of its capability closure and its raw extra rules (the admin role is the wildcard `*`). They are computed from the in-code registry and cached on the shared auth cache, which every role or capability change invalidates, so every pod answers the same.

| Kind | How it is defined |
|---|---|
| Preset (`admin`, `viewer`, `responder`, `editor`) | Computed live from the registry with `presetForLevel`. Built in and read-only. |
| Custom | `basePreset` (`none`, `viewer`, `responder`, `editor`) plus added and removed capabilities plus optional raw extra rules, then the `requires` closure. |
| Anonymous | Guest-safe (`publicSafe`) capabilities only, plus the [public defaults](#public-defaults). |

Removing a capability that another kept capability requires has no effect (the closure adds it back), so it is rejected as a validation issue at write time. `validateRoleDraft` in `@checkstack/auth-common` returns every issue at once, each with a `path` and a `fix`:

```ts
import { validateRoleDraft, diffRoleAccess } from "@checkstack/auth-common";

const issues = validateRoleDraft({
  draft: { kind: "custom", basePreset: "viewer", added: ["incident.manage"], removed: [], extraRules: [] },
  registry,
  knownRuleIds,
});
// [] when valid; otherwise [{ code, path, message, fix }, ...]
```

A role keeps the capabilities and rules of a plugin that is not loaded right now. When you change an existing role, pass what it stores as `existingCapabilities` and `existingExtraRules`: ids that are not registered are then accepted if the role already holds them, and refused if they are new.

Escalation protection: a caller may only grant capabilities (and raw rules) they hold themselves, and cannot change a role they hold.

### Guest presets

`GUEST_ACCESS_PRESETS` in `@checkstack/auth-common` are named sets of guest-safe capabilities (`capabilityIds`) and single access rules (`extraRules`) an admin applies to the Anonymous role in one step (Published pages only, Systems and their health, Status overview). They name capabilities by id. `auth-common` is a platform package and cannot import the domain `*-common` packages, so the ids are checked against the real registry by `bun run check:capabilities` in this repository:

```ts
import { GUEST_ACCESS_PRESETS, validateGuestPresets } from "@checkstack/auth-common";

validateGuestPresets({ registry }); // unknown ids, capabilities and rules that are not publicSafe, empty presets
```

Applying one sets exactly those capabilities (plus their `requires`) and those rules on Anonymous. `extraRules` is for a goal that must leave out what a capability requires: "Published pages only" opens public dashboards without the systems that `dashboards.viewPublished` requires. If you add a capability that guests should get with a preset, add its id to the preset.

### Public defaults

An access rule with `isPublic: true` is open to visitors on a new instance. Use it only for something an administrator publishes or shares on purpose. The rule is granted to the Anonymous role as a rule of its own, without a capability:

```ts
const published = defineAccessRule({
  plugin: pluginMetadata,
  resource: "published",
  label: "Published status page",
  labelPlural: "Published status pages",
  level: "read",
  description: "View published status pages (public)",
  isPublic: true,
});
```

- The defaults apply until an administrator saves a choice on the **Visitors** page (`role.access_chosen_at`). From then on that choice is complete: no start, upgrade or newly installed plugin adds a default to it.
- While nobody has chosen, the public default of a plugin installed at runtime opens at once, not at the next start.
- The rule must belong to exactly one `publicSafe` capability, which gives it its name on the Visitors page, and to every guest preset. `scripts/anonymous-defaults.test.ts` fails otherwise.

To say what a role really opens, start from its access rules, not from its capabilities:

```ts
import { describeRuleAccess } from "@checkstack/auth-common";

const { capabilityIds, otherRules } = describeRuleAccess({ rules: role.accessRules, registry });
```

### Agents and the API

`auth.getCapabilities` returns the registry grouped by feature with the presets and guest presets, `auth.previewRoleChange` is the dry run (issues, capability diff, affected users, warnings), and `auth.proposeRole` is the AI mutate tool that wraps it. Roles are created and updated with `auth.createCustomRole` and `auth.updateCustomRole` only; the former flat-rule-list `createRole` and `updateRole` are removed.

## Test it

`createTestPlugin` lists what your plugin registered, and `validateCapabilityRegistry` finds mistakes in it:

```ts
import { validateCapabilityRegistry } from "@checkstack/common";
import { createTestPlugin } from "@checkstack/test-utils-backend";

const t = createTestPlugin({ plugin });
expect(validateCapabilityRegistry({ capabilities: t.capabilities })).toEqual([]);
```
