---
title: "Common plugin guidelines"
description: "What belongs in a common package: the RPC contract, schemas, access rules and constants that a backend and a frontend share."
---

A common package (`<plugin>-common`) holds what your backend and your frontend both need: the RPC contract, its zod schemas, the access rules, routes and constants. It runs in the server and in the browser, so it contains neither server code nor React.

## What belongs in it

| Put it in the common package | Keep it out |
| --- | --- |
| The RPC contract and its client definition | Database clients, tables and queries |
| Zod schemas and the types inferred from them | Server APIs (`fs`, `path`, HTTP servers) |
| Access rules, resources and capabilities | Browser APIs (`window`, `document`) |
| Routes, ids, enums and other constants | React components and hooks |
| Pure helpers both sides use | Business logic of one side |

A common package may depend on `@checkstack/common`, on `@checkstack/frontend-api` for slot and route definitions, and on other `*-common` packages. It never depends on a `-backend` or `-frontend` package. The [dependency linter](/checkstack/developer-guide/tooling/dependency-linter/) enforces this.

## Create one

The scaffolder writes a working package with an example contract, schemas, access rules and a test:

```bash
# In the Checkstack repository: common + backend + frontend, no prompts
bun run create myfeature --kind full --location plugins --yes

# Only the common package
bun run create myfeature --kind common --location plugins --yes
```

For a plugin in your own repository, see [Plugin development](/checkstack/developer-guide/getting-started/plugin-development/).

```text
myfeature-common/
├── package.json            # checkstack.type: "common"
├── tsconfig.json
└── src/
    ├── index.ts            # what other packages import
    ├── plugin-metadata.ts  # pluginId and title
    ├── access.ts           # the resource and its rules
    ├── capabilities.ts     # what a role can grant
    ├── schemas.ts          # zod schemas and inferred types
    ├── routes.ts           # frontend routes
    └── rpc-contract.ts     # the contract and its client definition
```

## Import from the file, never from the index

Files inside the package import from the file that declares a name. An import from `./index` creates a cycle: the bundler then drops an export without an error, and the consumer reports `Module '...' has no exported member '...'`.

```ts
// src/rpc-contract.ts
import { itemAccess } from "./access";
import { ItemSchema } from "./schemas";
```

If you see that error although `src/index.ts` exports the name, look for an import from `./index` or `"."` in the package first.

## Access rules

`defineResource` declares a team-scopable resource once: its rule ids, its resource type and its labels. `label` and `labelPlural` are both required, because people read them wherever access is shown.

```ts
// src/access.ts
import { defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

export const itemResource = defineResource({
  plugin: pluginMetadata,
  id: "item",
  label: "Item",
  labelPlural: "Items",
  levels: {
    read: { description: "View items" },
    operate: { description: "Acknowledge and run items" }, // optional level
    manage: { description: "Create, change and delete items" },
  },
});

export const itemAccess = itemResource.rules; // { read, operate, manage }

itemResource.type; // "myfeature.item", the resource type of team grants
itemResource.allRules; // the rules as a list
itemAccess.read.id; // "item.read"
itemAccess.read.qualifiedId; // "myfeature.item.read", the id stored in roles
```

`defineAccessRule({ plugin, resource, label, labelPlural, level, description })` declares one rule that guards no team-scopable resource, such as a settings page. `flattenAccessRules(record)` returns every rule in a record.

The backend registers the resource with `env.registerResource({ resource: itemResource })`. How a rule and a team grant combine is explained in [Teams and resource access](/checkstack/developer-guide/backend/teams/).

## Schemas

Match the output schema to what the handler returns: `z.date()` for timestamps, `.nullable()` where the column is nullable. Leave the id out of the create schema, because the backend generates it.

```ts
// src/schemas.ts
import { partialUpdate } from "@checkstack/common";
import { z } from "zod";

export const ItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  createdAt: z.date(),
});
export type Item = z.infer<typeof ItemSchema>;

export const CreateItemSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().max(2000).optional(),
});
export const UpdateItemSchema = partialUpdate(CreateItemSchema);
```

An update changes only the fields the caller sends. Build its schema with `partialUpdate`, not with zod's `.partial()`: a field with a `.default()` still gets its default there when it is left out, so `{ name: "New" }` would reset it. `partialUpdate` removes the defaults, also inside nested objects. Merge the input into the stored value with `mergePartialUpdate({ schema, current, update })`, which keeps every omitted field and checks the result. Mark a field that only makes sense as a whole with `wholeValue(schema)`: it is then replaced, not merged.

## The contract

Declare each procedure with `proc()`. The access metadata is part of the contract, so the backend enforces it and the frontend derives its gates from it.

```ts
// src/rpc-contract.ts
import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";
import { itemAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import { CreateItemSchema, ItemSchema } from "./schemas";

export const itemContract = {
  listItems: proc({
    userType: "user",
    access: [itemAccess.read],
    instanceAccess: { by: "global" },
    docs: { summary: "List items, newest first." },
    ai: { label: "List items", effect: "read", description: "List items, newest first." },
  })
    .input(z.object({ limit: z.number().int().min(1).max(200).default(50) }))
    .output(z.array(ItemSchema)),

  createItem: proc({
    userType: "user",
    access: [itemAccess.manage],
    instanceAccess: { by: "global" },
    docs: { summary: "Create an item." },
    ai: { label: "Create item", effect: "mutate", description: "Create an item with a name." },
  })
    .input(CreateItemSchema)
    .output(ItemSchema),
};

export const ItemApi = createClientDefinition({ plugin: pluginMetadata, contract: itemContract });
```

| `userType` | Who may call it |
| --- | --- |
| `"public"` | Everybody. The access rules are checked, for a guest with the rules of the anonymous role. |
| `"authenticated"` | A signed-in user, an application (API key) or another backend plugin. |
| `"user"` | A signed-in user. An application is refused. |
| `"service"` | Another backend plugin. |
| `"anonymous"` | Everybody, without any access check. |

`instanceAccess` is required as soon as a rule comes from `defineResource`. `{ by: "global" }` means that the global rule alone decides; [Teams and resource access](/checkstack/developer-guide/backend/teams/) explains the modes that let a team manage its own items. [Routers and contracts](/checkstack/developer-guide/backend/plugins/#routers-and-contracts) shows how the backend implements the contract, and [Frontend plugins](/checkstack/developer-guide/frontend/plugins/) how a page calls it.

## AI exposure

Every procedure whose `userType` is `public`, `authenticated` or `user` declares how it appears to AI agents (the chat assistant, automation agents and external MCP clients). A procedure with an `effect` becomes a tool whose input and output schemas are the procedure's own schemas. `service` and `anonymous` procedures are never exposed; they declare `operationType` and `docs`, and no `ai`.

```ts
import { proc } from "@checkstack/common";

export const incidentContract = {
  listIncidents: proc({
    userType: "public",
    access: [incidentAccess.incident.read],
    instanceAccess: { by: "listFilter" },
    ai: {
      label: "List incidents", // required: people read it, it is never derived
      effect: "read", // "read" | "mutate" | "destructive"
      id: "incident.list", // optional, default `<pluginId>.<procedureKey>`
      description:
        "List incidents, optionally filtered by status or system. Find ids for {{tool:incident.get}} here.",
      core: true, // always offered without discovery, keep this set small
    },
  }).output(IncidentListSchema),

  rotateSigningKey: proc({
    operationType: "mutation", // no effect to derive it from, so say it
    userType: "user",
    access: [adminAccess.manage],
    docs: { summary: "Replace the signing key." },
    ai: { exclude: "Returns signing key material." },
  }).output(KeySchema),
};
```

| Variant of `ai` | Meaning |
| --- | --- |
| `{ label, effect: "read", description, id?, transports?, core?, callAssistant?, callAssistantFirst?, projectResult? }` | A read tool. `description` may name other tools with `{{tool:<id>}}`. |
| `{ label, effect: "mutate" \| "destructive", description, preview?, ... }` | A generated write tool. Its dry run checks the call against the input schema and reports every issue at once; the call then runs as the user with the procedure's own access rules. |
| `{ exclude: "<specific reason>" }` | Deliberately not a tool: credentials, binary or streaming plumbing, or the AI mechanism itself. |
| `{ handTool: <ref> }` | A hand-written tool covers this procedure. `<ref>` is made with `defineAiToolRef` in the owning `*-common` package. |

The operation follows from the effect: `read` is a query, `mutate` and `destructive` are mutations. Write `operationType` only where there is no effect, or for a read that must be a `POST`.

## Mutation preview

A generated mutation tool needs no hand-written code. To make its confirm card name the object and show a diff, add a declarative `preview` (plain data, so it stays in the contract):

```ts
updateSystem: proc({
  userType: "user",
  access: [catalogAccess.system.manage],
  instanceAccess: { by: "id", idParam: "id" },
  ai: {
    label: "Update system",
    effect: "mutate",
    description: "Rename or re-describe a system. Find the id with {{tool:catalog.listSystems}}.",
    preview: {
      summary: 'Update system "{current.name}"[ to "{input.name}"].',
      current: {
        procedure: "getSystem",
        args: { systemId: "id" },
        notFound: "No system with that id. Find it with {{tool:catalog.listSystems}}.",
      },
      diff: { name: "name", description: "description" },
    },
  },
}).input(UpdateSystemInputSchema).output(SystemSchema),
```

`{input.<path>}` and `{current.<path>}` fill from the call and the loaded object, `[...]` is dropped when a placeholder inside it is empty, and `{input.flag? text}` prints `text` only when the flag is set. `current.procedure` must be a read procedure of the same contract; `check:ai-surface` and the registration audit reject a preview that points at a missing procedure or argument.

Choose `effect` by what the call does: queries are `read`, creates, updates and toggles are `mutate`, and deletes, revokes, installs, uninstalls and bulk deletes are `destructive`. A test of a draft, a preview that fetches an address the caller names and a script run are `mutate`, not `read`. When only some inputs are harmful, keep `mutate` and add [`destructiveWhen`](/checkstack/developer-guide/ai/permission-mode/). A setting that deletes data once saved sets `effect: "destructive"` on `ai.update` of `defineSettings`. Write calm prose descriptions that say what the tool returns, when to use it and where required ids come from. Keep `projectResult` in the `*-common` package when it is pure.

The CI guard `bun run check:ai-exposure` imports every `*-common` contract and fails for a procedure that lacks `ai`, has an empty `exclude` or `description`, or uses an unknown `effect`.

## Test it

Test the schemas and what other plugins rely on, such as the stored rule ids:

```ts
import { describe, expect, it } from "bun:test";
import { itemAccess } from "./access";
import { CreateItemSchema } from "./schemas";

describe("myfeature-common", () => {
  it("keeps the rule ids stored in roles", () => {
    expect(itemAccess.read.qualifiedId).toBe("myfeature.item.read");
  });

  it("refuses an empty name", () => {
    expect(CreateItemSchema.safeParse({ name: "" }).success).toBe(false);
  });
});
```

## Naming

- Package: `<plugin>-common`, in your own npm scope (`@checkstack/` is for the packages of the Checkstack repository).
- Contract: `itemContract`; client definition: `ItemApi`.
- Resource: `itemResource`; its rules: `itemAccess`.

## Next steps

- [Backend plugins](/checkstack/developer-guide/backend/plugins/) - implement the contract
- [Frontend plugins](/checkstack/developer-guide/frontend/plugins/) - call it from a page
- [Teams and resource access](/checkstack/developer-guide/backend/teams/) - let teams manage their own resources
- [Versioned configurations](/checkstack/developer-guide/backend/versioned-configs/) - change a stored shape later
