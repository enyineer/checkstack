---
title: "Common Plugin Guidelines"
description: "Conventions for common packages that share contracts, types, schemas, and access rules between frontend and backend plugins."
---

## Overview

Common plugins (e.g., `catalog-common`, `healthcheck-common`) are special plugin packages designed to define **contracts** and share types, schemas, and access rules between frontend and backend plugins. They contain code that is agnostic to the runtime environment and can safely be imported by both frontend and backend packages.

**Key Purpose**: Common packages define the **contract** for type-safe RPC communication using oRPC, serving as the single source of truth for API definitions.

## Dependency Architecture Rules

**Strict dependency isolation must be enforced:**

- **Frontend plugins** → May only depend on other frontend plugins OR common plugins
- **Backend plugins** → May only depend on other backend plugins OR common plugins
- **Common plugins** → May ONLY depend on other common plugins

This ensures clean separation of concerns and prevents runtime-specific code from leaking into shared packages.

## When to Create a Common Plugin

Create a common plugin when you need to:

1. **Define RPC Contracts**: Create type-safe oRPC contracts that both frontend and backend implement
2. **Share Access Rule Definitions**: Export access rule constants that both frontend and backend need to reference
3. **Share Type Definitions**: Define types/interfaces used across frontend and backend (via Zod schemas)
4. **Share Validation Schemas**: Define Zod schemas for data validation and type inference
5. **Share Constants**: Export enums, configuration constants, or other shared values

## What Belongs in Common Plugins

### ✅ Safe to Include

- **RPC Contracts**: Type-safe contract definitions using `@orpc/contract`
  ```typescript
  import { oc } from "@orpc/contract";
  
  const _base = oc.$meta<Metadata>({});
  
  export const myContract = {
    getData: _base
      .meta({ access: [access.read.id] })
      .output(z.array(DataSchema)),
  };
  ```

- **Access Rule Definitions: Type-safe access rule objects and lists
  ```typescript
  export const access = {
    entityRead: {
      id: "entity.read",
      description: "Read entity data",
    },
  };
  ```

- **Zod Schemas**: For validation and type inference
  ```typescript
  export const ItemSchema = z.object({
    id: z.string(),
    name: z.string(),
  });
  ```

- **Type Definitions**: TypeScript types/interfaces (preferably inferred from Zod)
  ```typescript
  export type Item = z.infer<typeof ItemSchema>;
  ```

### ❌ Never Include

- Node.js-specific APIs (`fs`, `path`, server code)
- Browser-specific APIs (`window`, `document`)
- Database clients or ORM instances
- HTTP clients or server frameworks
- Backend business logic or services
- React components or hooks

## Quick Start

### 1. Scaffold Plugin with CLI

The fastest way to create a common plugin is using the CLI:

```bash
# Whole plugin (common + backend + frontend), no prompts
bun run create myfeature --kind full --location plugins --yes

# Only the common package
bun run create myfeature --kind common --location plugins --yes
```

Run `bun run create` without flags to be prompted for the kind, location, name and description. The command also writes one root changeset and refreshes the TypeScript references.

This will create a complete common package with:
- ✅ Package configuration with required dependencies (`@orpc/contract`, `zod`)
- ✅ TypeScript configuration
- ✅ Access rule definitions (read/manage pattern)
- ✅ Example Zod schemas with input/output types
- ✅ Complete oRPC contract with CRUD operations
- ✅ Barrel exports following circular dependency prevention
- ✅ Initial changeset for version management

**Generated structure:**
```text
plugins/myfeature-common/
├── .changeset/
│   └── initial.md              # Version changeset
├── package.json                # Dependencies
├── tsconfig.json               # TypeScript config
├── README.md                   # Documentation
└── src/
    ├── index.ts                # Barrel exports
    ├── access.ts              # Access rule definitions
    ├── schemas.ts              # Zod schemas
    └── rpc-contract.ts         # oRPC contract
```

### 2. Install Dependencies

```bash
cd plugins/myfeature-common
bun install
```

### 3. Customize Your Contract

The generated plugin is a working example. Customize it for your domain:

#### Update Access Rules

**src/access.ts:**

```typescript
import { defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

export const myFeatureResource = defineResource(pluginMetadata, "myfeature", {
  label: "My feature",
  levels: {
    read: { description: "Read myfeature data" },
    manage: { description: "Manage myfeature data" },
  },
});

export const myFeatureAccess = myFeatureResource.rules;
```

#### Define Your Schemas

**src/schemas.ts:**

```typescript
import { z } from "zod";

// Output schema (matches database)
export const MyItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type MyItem = z.infer<typeof MyItemSchema>;

// Input schema (omits id and timestamps)
export const CreateMyItemSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().optional(),
});

export type CreateMyItem = z.infer<typeof CreateMyItemSchema>;
```

#### Update Your Contract

**src/rpc-contract.ts:**

```typescript
import { oc } from "@orpc/contract";
import { z } from "zod";
import { MyItemSchema, CreateMyItemSchema } from "./schemas";
import { access } from "./access";

export interface MyFeatureMetadata {
  access?: string[];
}

const _base = oc.$meta<MyFeatureMetadata>({});

export const myFeatureContract = {
  getItems: _base
    .meta({ access: [access.myFeatureRead.id] })
    .output(z.array(MyItemSchema)),

  createItem: _base
    .meta({ access: [access.myFeatureManage.id] })
    .input(CreateMyItemSchema)
    .output(MyItemSchema),
};

export type MyFeatureContract = typeof myFeatureContract;
```

### 4. Verify

```bash
# Type check
bun run typecheck

# Lint
bun run lint
```

That's it! Your common package is ready to be consumed by backend and frontend plugins.

## The `@checkstack/common` Core Package

The `@checkstack/common` package is a special core package located in `core/common/` that provides shared type definitions and utilities used across the entire codebase. This is the foundation that all common plugins can depend on.

**What it contains:**
- Core type definitions (e.g., `AccessRule`, `PluginMetadata`)
- Access rule utilities (`defineResource`, `defineAccessRule`, `foreignResourceType`)
- Fundamental interfaces used across plugins
- Zero runtime dependencies

**Who can use it:**
- ✅ All common plugins (including plugin-specific common packages like `catalog-common`)
- ✅ Backend API packages (like `@checkstack/backend-api`)
- ✅ Frontend API packages (like `@checkstack/frontend-api`)
- ✅ Backend and frontend plugins (when they need core types)

### Access Rule Types

```typescript
import type { AccessRule, AccessLevel } from "@checkstack/common";

// AccessLevel: "read" | "manage"

// AccessRule interface
interface AccessRule {
  id: string;
  description?: string;
  isAuthenticatedDefault?: boolean;
  isPublicDefault?: boolean;
}

// ResourceAccessRule extends AccessRule with resource and action
interface ResourceAccessRule extends AccessRule {
  resource: string;
  level: AccessLevel;
}
```

### defineResource and defineAccessRule

`defineResource` declares a team-scopable resource once: its rule ids, its resource type and its labels.

```typescript
import { defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

const catalogResource = defineResource(pluginMetadata, "catalog", {
  label: "Catalog entry",
  levels: {
    read: { description: "Read catalog data" },
    manage: { description: "Manage catalog data" },
  },
});

catalogResource.type;      // "catalog.catalog" (branded ResourceType)
catalogResource.rules;     // { read, manage } with ids "catalog.read" and "catalog.manage"
catalogResource.allRules;  // [read, manage], for registration
```

`defineAccessRule(pluginMetadata, { resource, level, description })` declares ONE rule that guards no team-scopable resource (a settings page, an admin surface). `flattenAccessRules(record)` returns every rule found in a record.

### rule.qualifiedId

Every access rule carries its fully-qualified id, `plugin.resource.level`, as `rule.qualifiedId` (the plain `rule.id` stays `resource.level`). The RPC middleware, `SignalService` and AI tool gates use it, so there is no helper to call:

```typescript
import { catalogAccess } from "./access";

const qualifiedId = catalogAccess.system.read.qualifiedId;
// "catalog.system.read"
```

> **Note:** `qualifyAccessRuleId(pluginMetadata, rule)` was removed. Read `rule.qualifiedId` instead. The qualified ids are the persisted ids, so existing roles and grants are unaffected.

This ensures that all packages can reference core types without creating circular dependencies or violating the architecture rules.

## Package Structure

A typical common plugin structure:

```text
plugins/
  catalog-common/
    package.json
    tsconfig.json
    src/
      index.ts          # Barrel export
      access.ts              # Access rule definitions
      schemas.ts        # Zod schemas and type definitions
      rpc-contract.ts   # oRPC contract definition
      constants.ts      # Shared constants (optional)
      utils.ts          # Pure utility functions (optional)
```

## Package Configuration

### Mandatory Dependencies

The `-common` package must have these dependencies to support oRPC contracts:

```json
{
  "dependencies": {
    "@checkstack/common": "workspace:*",
    "@orpc/contract": "^1.13.2",
    "zod": "^3.23.0"
  }
}
```

### package.json

```json
{
  "name": "@checkstack/catalog-common",
  "version": "0.0.1",
  "type": "module",
  "exports": {
    ".": {
      "import": "./src/index.ts"
    }
  },
  "dependencies": {
    "@checkstack/common": "workspace:*",
    "@orpc/contract": "^1.13.2",
    "zod": "^3.23.0"
  },
  "devDependencies": {
    "typescript": "^5.7.2"
  }
}
```

**Key points:**
- Use `workspace:*` for internal dependencies
- Only depend on `@checkstack/common` for shared type definitions like `AccessRule`
- Include `@orpc/contract` and `zod` for contract and schema definitions
- Do NOT depend on `@checkstack/backend-api`, `@checkstack/frontend-api`, or any runtime-specific packages
- Common plugins must maintain minimal dependencies to ensure they can be safely imported anywhere

### tsconfig.json

Common plugins should extend the shared common configuration:

```json
{
  "extends": "@checkstack/tsconfig/common.json",
  "include": ["src"]
}
```

See Monorepo Tooling for more information.

## Mandatory Project Structure

To prevent circular dependencies (which cause `ReferenceError: Cannot access 'X' before initialization` at runtime), follow this strict file layout for all `-common` packages:

### File Organization

1. **`src/access.ts`**: Define access rules using `defineResource` / `defineAccessRule`
2. **`src/schemas.ts`**: Define all Zod schemas and derive types
3. **`src/rpc-contract.ts`**: Define the oRPC contract
4. **`src/index.ts`**: Barrel file that exports everything

### The Golden Rule

**Internal package files (like `rpc-contract.ts`) MUST NEVER import from `./index`.** 

Doing so creates a circular loop when the barrel file also exports the contract, leading to uninitialized variable errors in tests and at runtime.

```typescript
// ✅ Good - Import from specific files
import { catalogAccess } from "./access";
import { SystemSchema } from "./schemas";

// ❌ Bad - Creates circular dependency
import { catalogAccess, SystemSchema } from "./index";
```

### Example Structure

**src/access.ts:**
```typescript
import { defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

export const catalogResource = defineResource(pluginMetadata, "catalog", {
  label: "Catalog entry",
  levels: {
    read: { description: "Read catalog entities" },
    manage: { description: "Manage catalog entities" },
  },
});

export const catalogAccess = catalogResource.rules;
```

**src/schemas.ts:**
```typescript
import { z } from "zod";

export const SystemSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(["healthy", "degraded", "unhealthy"]),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type System = z.infer<typeof SystemSchema>;

export const CreateSystemSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().optional(),
});
```

**src/rpc-contract.ts:**
```typescript
import { oc } from "@orpc/contract";
import { z } from "zod";
import { SystemSchema, CreateSystemSchema } from "./schemas"; // Direct import
import { catalogAccess } from "./access"; // Direct import

// 1. Define metadata type (must match backend-api's ProcedureMetadata structure)
export interface CatalogMetadata {
  access?: string[];
}

// 2. Create base builder with metadata support
const _base = oc.$meta<CatalogMetadata>({});

export const catalogContract = {
  listSystems: _base
    .meta({ access: [access.catalogRead.id] })
    .output(z.array(SystemSchema)),
  
  createSystem: _base
    .meta({ access: [access.catalogManage.id] })
    .input(CreateSystemSchema)
    .output(SystemSchema),
};

export type CatalogContract = typeof catalogContract;
```

**src/index.ts:**
```typescript
// Export access rules
export { catalogResource, catalogAccess } from "./access";

// Export schemas and types
export * from "./schemas";

// CRITICAL: Use explicit named re-exports for the contract
// Using export * can lead to silent export failures in some bundler configurations
export { catalogContract, type CatalogContract } from "./rpc-contract";
```

## Defining RPC Contracts

### Step 1: Define Domain Schemas

Define the core data models using Zod in `src/schemas.ts`. **Match database output types exactly** (using `z.date()` for timestamps and `.nullable()` where appropriate):

```typescript
import { z } from "zod";

export const SystemSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(["healthy", "degraded", "unhealthy"]),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type System = z.infer<typeof SystemSchema>;
```

### Step 2: Define Input Schemas

**Best Practice**: **Always omit the `id` field** from creation schemas. The backend should generate unique identifiers.

```typescript
export const CreateSystemSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().optional(),
  status: z.enum(["healthy", "degraded", "unhealthy"]).optional(),
});

export const UpdateSystemSchema = CreateSystemSchema.partial();
```

Using `z.enum` ensures frontend gets exact type inference for allowed values, avoiding unsafe type casting.

### Step 3: Define RPC Contract

Define your contract in `src/rpc-contract.ts` using the `oc` builder from `@orpc/contract`.

```typescript
import { oc } from "@orpc/contract";
import type { ProcedureMetadata } from "@checkstack/common";
import { z } from "zod";
import { SystemSchema, CreateSystemSchema, UpdateSystemSchema } from "./schemas";
import { access } from "./access";

// Use ProcedureMetadata from @checkstack/common for full auth control
const _base = oc.$meta<ProcedureMetadata>({});

export const catalogContract = {
  // User-only endpoints with access requirements
  listSystems: _base
    .meta({ userType: "user", access: [access.catalogRead.id] })
    .output(z.array(SystemSchema)),
  
  getSystem: _base
    .meta({ userType: "user", access: [access.catalogRead.id] })
    .input(z.string())
    .output(SystemSchema),
  
  createSystem: _base
    .meta({ userType: "user", access: [access.catalogManage.id] })
    .input(CreateSystemSchema)
    .output(SystemSchema),
  
  // Public endpoint (no auth required)
  getPublicInfo: _base
    .meta({ userType: "anonymous" })
    .output(z.object({ version: z.string() })),

  // Service-to-service endpoint
  internalSync: _base
    .meta({ userType: "service" })
    .output(z.void()),
};

export type CatalogContract = typeof catalogContract;
```

## Contract-Based Auth Enforcement

The `ProcedureMetadata` interface from `@checkstack/common` provides declarative auth control:

```typescript
import type { ProcedureMetadata } from "@checkstack/common";

// ProcedureMetadata interface:
interface ProcedureMetadata {
  userType?: "anonymous" | "user" | "service" | "authenticated";
  access?: string[];
}
```

### userType Options

| Value | Description |
|-------|-------------|
| `"anonymous"` | No authentication required (public endpoints) |
| `"user"` | Only real users (frontend authenticated) |
| `"service"` | Only services (backend-to-backend) |
| `"authenticated"` | Either users or services, but must be authenticated (default) |

### AI exposure (`meta.ai`)

Every procedure whose `userType` is `public`, `authenticated` or `user` must declare how it appears to AI agents (the chat assistant, headless automation agents and external MCP clients). `ai-backend` projects each procedure with an `effect` into a tool whose input and output schemas are the procedure's own zod schemas, so the tool surface cannot drift from the contract. `service` and `anonymous` procedures are never exposed and need no `ai`.

```ts
import { proc } from "@checkstack/common";

export const incidentContract = {
  listIncidents: proc({
    userType: "public",
    access: [incidentAccess.incident.read],
    ai: {
      effect: "read", // "read" | "mutate" | "destructive", never inferred
      name: "incident.list", // optional, default `<pluginId>.<procedureKey>`
      description:
        "List incidents, optionally filtered by status or system. Find ids for {{tool:incident.get}} here.",
      core: true, // always offered without discovery, keep this set small
      // projectResult: optional pure, defensive lean projection of the output
    },
  }).output(IncidentListSchema),

  rotateSigningKey: proc({
    operationType: "mutation", // no effect to derive it from, so say it
    userType: "user",
    access: [adminAccess.manage],
    ai: { exclude: "Returns signing key material." },
  }).output(KeySchema),
};
```

The variants of `ai` are:

| Variant | Meaning |
|---------|---------|
| `{ effect: "read", description, name?, transports?, core?, projectResult? }` | Expose as a read tool. `description` may reference other tools with `{{tool:<name>}}` placeholders, resolved at registration (`resolveAiToolPlaceholders` in `@checkstack/common`). |
| `{ effect: "mutate" \| "destructive", description, preview?, ... }` | Expose as a GENERATED mutation tool: its dry run validates the call against the procedure's input schema (every issue at once) and returns a readable confirm card, then the call runs as the user with the procedure's own access rules. `preview` shapes the card (below). |
| `{ exclude: "<specific reason>" }` | Deliberately not a tool: credential material, binary or streaming plumbing, or the AI mechanism itself. |
| `{ handTool: <ref> }` | A hand-authored tool covers this procedure (a cross-procedure workflow such as `healthcheck.propose`). `<ref>` is a typed `AiToolRef` made with `defineAiToolRef` in the owning `*-common` package; the backend names the same ref when it registers the tool, so a rename cannot drift. |

The query/mutation kind of a procedure is derived from `effect` (`read` is a query, `mutate` and `destructive` are mutations), so you never write `operationType` next to an `effect`. The variants with no effect (`exclude`, `handTool`) and `service` / `anonymous` procedures say it explicitly, as does a read that must be a `POST`.

### Mutation preview

A generated mutation tool needs no hand-written code. To make its confirm card name the object and show a diff, add a declarative `preview` (plain data, so it stays in the contract):

```ts
updateSystem: proc({
  userType: "user",
  access: [catalogAccess.system.manage],
  instanceAccess: { by: "id", param: "id" },
  ai: {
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

Choose `effect` by what the call does: queries are `read`, creates, updates and toggles are `mutate`, and deletes, revokes, uninstalls and bulk deletes are `destructive`. Write calm prose descriptions that say what the tool returns, when to use it and where required ids come from. Keep `projectResult` in the `*-common` package when it is pure.

The CI guard `bun run check:ai-exposure` imports every `*-common` contract and fails for a procedure that lacks `ai`, has an empty `exclude` or `description`, or uses an unknown `effect`.

### Backend Enforcement

`implementContract` from `@checkstack/backend-api` returns the oRPC builder with the correlation and auth middleware already applied, so auth is always enforced from contract metadata:

```typescript
import { implementContract, type RealUser } from "@checkstack/backend-api";
import { catalogContract } from "@checkstack/catalog-common";

// Create the implementer (auth middleware is built in)
const os = implementContract(catalogContract);

// Auth and access rules are automatically enforced!
return os.router({
  listSystems: os.listSystems.handler(async ({ context }) => {
    // context.user is guaranteed to be RealUser by contract meta
    const userId = (context.user as RealUser).id;
    // ...
  }),
});
```

This approach:
- **Self-documenting**: Security requirements are visible in the contract
- **Automatic enforcement**: No manual middleware chaining needed
- **Type-safe**: Contract meta determines context.user type

### In Common Plugin (`catalog-common/src/access.ts`)

```typescript
import { defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

export const catalogResource = defineResource(pluginMetadata, "catalog", {
  label: "Catalog entry",
  levels: {
    read: { description: "Read catalog entities" },
    manage: { description: "Manage catalog entities" },
  },
});

export const catalogAccess = catalogResource.rules;
```

> **Note**: There is no per-rule default flag and no "users" role. Roles get access through capabilities. See [Backend Plugin Development](/checkstack/developer-guide/backend/plugins/#roles-get-access-through-capabilities) for details.

### In Backend Plugin

```typescript
import { implementContract, type RealUser } from "@checkstack/backend-api";
import { catalogContract, catalogResource } from "@checkstack/catalog-common";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // Register the resource (its rules, resolver and inheritance) with the core
    env.registerResource(catalogResource);

    env.registerInit({
      // ...
      init: async ({ rpc }) => {
        // Contract-based implementation with auto auth enforcement
        const os = implementContract(catalogContract);
        
        const router = os.router({
          listSystems: os.listSystems.handler(async ({ context }) => {
            // Auth and access rules auto-enforced from contract meta
            const userId = (context.user as RealUser).id;
            // Implementation...
          }),
        });
        
        rpc.registerRouter(router);
      },
    });
  },
});
```

### In Frontend Plugin

```typescript
import { access } from "@checkstack/catalog-common";
import { useApi, accessApiRef } from "@checkstack/frontend-api";

export const CatalogConfigPage = () => {
  const accessApi = useApi(accessApiRef);
  
  // Use typed access rule constants - no hardcoded strings!
  const canManage = accessApi.useAccess(access.catalogManage.id);
  
  // ...
};
```

## Benefits of This Approach

1. **Type Safety**: Full end-to-end type safety from DB to frontend
2. **Runtime Validation**: Zod schemas provide runtime validation for all API inputs and outputs
3. **No Contract Drift**: Compile-time errors if backend implementation doesn't match contract
4. **Improved DX**: Auto-completion and type checking for all RPC calls
5. **Single Source of Truth**: Contract definition is the authoritative API specification
6. **Self-Documenting**: Access requirements declared in contract metadata
7. **Refactoring Support**: IDE can find all usages when renaming
8. **No Duplication**: Eliminates hardcoded strings and duplicate type definitions

## Migrating Legacy Interfaces

In older parts of the codebase, contracts might be defined as simple TypeScript interfaces:

```typescript
// Legacy src/rpc-contract.ts
export interface MyLegacyContract {
  getData: (id: string) => Promise<Data[]>;
  updateData: (input: { id: string; data: Partial<Data> }) => Promise<Data>;
}
```

To migrate to the oRPC pattern:

1. **Define Zod Schemas**: Create schemas for `Data`, `CreateInput`, etc., in `src/schemas.ts`
2. **Rewrite with oc**: Use `oc.$meta<MyMetadata>({})` to create a base builder
   ```typescript
   const _base = oc.$meta<MyMetadata>({});

   export const myContract = {
     getData: _base
       .meta({ access: [access.myRead.id] })
       .input(z.string())
       .output(z.array(DataSchema)),

     updateData: _base
       .meta({ access: [access.myManage.id] })
       .input(z.object({ id: z.string(), data: DataSchema.partial() }))
       .output(DataSchema),
   };
   ```
3. **Update Type Exports**: Replace the `interface` with a `typeof` export
   ```typescript
   export type MyContract = typeof myContract;
   ```
4. **Update Router**: Refactor backend router to use `os.router()` and manual middleware
5. **Update Frontend**: Import the client type from the common package (`MyClient`)

## Troubleshooting Type Export Issues

If you encounter `TS2305: Module 'X' has no exported member 'Y'` in the frontend after restructuring a common package:

### 1. Verify Named Re-exports

Ensure `src/index.ts` uses **explicit named re-exports** instead of `export *`:

```typescript
// ✅ Good - Explicit named re-exports
export { myContract, type MyContract } from "./rpc-contract";

// ❌ Risky - Can fail to propagate types in complex monorepos
export * from "./rpc-contract";
```

This is the most common cause of `TS2305` in complex monorepos, as `export *` can fail to propagate types if the compiler doesn't trace the internal dependency tree correctly.

### 2. Remove Stale dist Folder

If a `dist` folder exists in your common package, **delete it**:

```bash
rm -rf dist
```

In source-resolving monorepos, a stale `dist` folder can shadow your updated source files, causing the compiler to see old types or no types at all.

### 3. Clear Consumer Cache

The consumer (frontend/backend) might have a stale TypeScript cache:

```bash
rm -rf tsconfig.tsbuildinfo node_modules/.cache
```

Restart the TypeScript Language Server or `bun run dev` process to pick up new declaration files.

### 4. Verify No Circular Dependencies

If a member remains missing despite being in `src/index.ts`, it is likely being silently omitted due to a circular dependency loop. **NEVER** import from the barrel file within its children.

## Naming Conventions

- **Package Name**: `@checkstack/<plugin>-common`
- **Access rule IDs**: Use dot notation: `entity.read`, `incident.manage`
- **Access rule constants**: Use camelCase: `entityRead`, `incidentManage`
- **Contract Names**: Use camelCase suffix: `catalogContract`, `healthCheckContract`
- **Exports**: Always use barrel exports in `index.ts`

## Testing

Common plugins should be tested with unit tests that verify:
- Type definitions are correct
- Validation schemas work as expected
- Utility functions produce correct outputs
- Access rule lists contain expected access rules
- Contract metadata is properly defined

Since common plugins have minimal runtime dependencies, they're easy to test:

```typescript
import { describe, expect, test } from "bun:test";
import { catalogResource } from "./access";
import { SystemSchema } from "./schemas";

describe("Access Rules", () => {
  test("the resource contains all access rules", () => {
    expect(catalogResource.allRules).toHaveLength(2);
  });

  test("access rule IDs are correctly formatted", () => {
    expect(catalogResource.rules.read.id).toBe("catalog.read");
  });
});

describe("Schemas", () => {
  test("SystemSchema validates correct data", () => {
    const result = SystemSchema.safeParse({
      id: "sys-1",
      name: "Test System",
      status: "healthy",
      metadata: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    
    expect(result.success).toBe(true);
  });
  
  test("SystemSchema rejects invalid status", () => {
    const result = SystemSchema.safeParse({
      id: "sys-1",
      name: "Test System",
      status: "invalid",
      metadata: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    
    expect(result.success).toBe(false);
  });
});
```

## Next Steps

- [Backend Plugin Development](/checkstack/developer-guide/backend/plugins/) - Implement contracts in backend routers
- [Frontend Plugin Development](/checkstack/developer-guide/frontend/plugins/) - Consume contracts in frontend clients
- [Extension Points](/checkstack/developer-guide/frontend/extension-points/)
- [Versioned Configurations](/checkstack/developer-guide/backend/versioned-configs/)
