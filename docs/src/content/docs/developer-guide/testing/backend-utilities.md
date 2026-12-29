---
title: "Backend Utilities"
description: "Mocks and helpers from @checkstack/test-utils-backend for side-effect-free testing of database, queue, fetch, logger, and RPC code."
---

The `@checkstack/test-utils-backend` package bundles mocks and helpers for writing fast, side-effect-free unit tests against backend plugin code. This page walks through every utility and the patterns we use them in.

## Overview

### Philosophy: Side-Effect-Free Testing

The test utilities in Checkstack follow a critical principle: **prevent side-effect poisoning** during test execution.

**Side-effect poisoning** occurs when importing a module triggers production code that requires a full production environment (e.g., database connections, environment variable validation, service initialization). This makes tests fragile, slow, and environment-dependent.

To prevent this, Checkstack externalizes all testing utilities into dedicated packages:

- **`@checkstack/test-utils-backend`**: Core mocks for backend services (DB, Logger, Fetch, Queues)
- **`createMockRpcContext`** (also from `@checkstack/test-utils-backend`): the API-level RpcContext mock

> **CRITICAL**: Never import from main entry points like `@checkstack/backend` in unit tests. Always use the dedicated test utility packages.

### Why Use These Utilities?

- **Consistent behavior**: Standardized mocks across the entire codebase
- **Chainable interfaces**: Mocks support the same fluent API as production services
- **Zero configuration**: Works out of the box with sensible defaults
- **Type-safe**: Full TypeScript support with proper type inference
- **Maintained centrally**: Updates propagate to all tests automatically

---

## Installation and Setup

### Adding to Your Package

Add the test utilities to your `devDependencies`:

```json
{
  "devDependencies": {
    "@checkstack/test-utils-backend": "workspace:*",
    "@checkstack/backend-api": "workspace:*"
  }
}
```

### Import Patterns

```typescript
// Import core mocking utilities
import {
  createMockDb,
  createMockLogger,
  createMockFetch,
  createMockQueueManager,
} from "@checkstack/test-utils-backend";

// Import RPC context mocking (same package)
import { createMockRpcContext } from "@checkstack/test-utils-backend";
```

### Basic Test Structure

```typescript
import { describe, test, expect, mock } from "bun:test";
import { createMockDb, createMockLogger } from "@checkstack/test-utils-backend";
import { MyService } from "./my-service";

describe("MyService", () => {
  test("should process data correctly", async () => {
    const mockDb = createMockDb();
    const mockLogger = createMockLogger();
    const service = new MyService(mockDb, mockLogger);

    await service.processData({ foo: "bar" });

    expect(mockDb.insert).toHaveBeenCalled();
    expect(mockLogger.info).toHaveBeenCalledWith("Processing data...");
  });
});
```

---

## Testing a whole plugin: createTestPlugin and callRouter

`createTestPlugin` runs a backend plugin's real `register()` and `init()` against fake core services, so a test asserts what the plugin registered and calls its router without a database, queue or server. `callRouter` calls a procedure through the real middleware chain (user type, access rules, `instanceAccess`) as a principal you choose.

```ts
import { describe, it, expect } from "bun:test";
import {
  callRouter,
  callRouterError,
  createTestPlugin,
  userPrincipal,
} from "@checkstack/test-utils-backend";
import { widgetsContract, widgetResource } from "@acme/widgets-common";
import widgetsBackend from "./index";
import type { createWidgetsRouter } from "./router";

describe("widgets backend", () => {
  it("registers its router and its resource", async () => {
    const t = createTestPlugin({ plugin: widgetsBackend });
    await t.init();

    expect(t.routers.map((router) => router.contract)).toEqual([widgetsContract]);
    expect(t.resources.map((entry) => entry.resource.type)).toContain(widgetResource.type);
  });

  it("refuses a user without the rule", async () => {
    const t = createTestPlugin({ plugin: widgetsBackend });
    await t.init();
    const router = t.routerAt<ReturnType<typeof createWidgetsRouter>>();

    const error = await callRouterError({
      procedure: router.listWidgets,
      input: {},
      as: userPrincipal({ id: "u2", rules: [] }),
    });
    expect(error).toMatchObject({ code: "FORBIDDEN" });
  });
});
```

### What createTestPlugin refuses

A plugin that passes its tests should start on a real instance, so the harness refuses what the host refuses:

- a contribution without an id, with an id in another plugin's namespace or used twice, a config schema with a field that has no description or no bound, and a call of a method the extension point does not have;
- two jobs or workers with one id, two jobs with one schedule, a cron pattern that does not parse;
- a hook payload its schema refuses, in `emitHook` and in `fireHook`.

```ts
it("registers a strategy the host accepts", async () => {
  const t = createTestPlugin({ plugin: widgetsBackend });
  await t.init(); // throws with the reason when the host would refuse something

  expect(t.contributionsTo(healthCheckStrategyExtensionPoint)).toHaveLength(1);
});
```

If your plugin OFFERS an extension point, give contributors the same help: declare what each method of the handle takes.

```ts
export const pagingExtensionPoint = createExtensionPoint<PagingExtensionPoint>({
  plugin: pluginMetadata,
  id: "provider",
  // ids are written without the plugin id; the config is checked for bounds
  contributions: { register: { ids: "local", boundedConfigs: ["config"] } },
});
```

### What createTestPlugin returns

`register()` runs when you call `createTestPlugin`; `init()`, `afterPluginsReady()` and `boot()` (both) run when you call them on the result. A plugin with an `async` `register()` is registered once `await test.registered` settles (the lifecycle methods wait for it themselves); a synchronous `register()` is already done.

| Property | What it holds |
| --- | --- |
| `routers`, `routerAt()` | Routers handed to `rpc.registerRouter`, with their contracts |
| `jobs`, `workers` | Queue jobs and workers registered, with their resolved names |
| `settings`, `accessRules`, `resources`, `capabilities` | What `register()` declared |
| `contributions`, `contributionsTo(ref)` | What the plugin contributed to extension points |
| `ownedExtensionPoints` | Extension points the plugin offers |
| `cleanups`, `readinessChecks`, `shutdownHooks` | The `registerCleanup`, `registerReadinessCheck` and `registerShutdownHook` calls |
| `emittedHooks`, `fireHook`, `runJob`, `runWorker`, `deleteUser` | Drive and observe the plugin's runtime behavior |
| `services.get(ref)` | The fake behind a core service ref |

`register()` runs in the environment an instance gives it, and `init()` is followed by the contract checks of the host, so a plugin that would not start fails its test with the same coded error (see [Boot rules and errors](/checkstack/developer-guide/reference/boot-rules/)). The id rules for installed plugins apply too; pass `firstParty: true` for a plugin that ships with the platform.

The core services most plugins use have a fake by default: logger, database mock, config, settings, queue, cache, event bus, signals, fetch, auth, RPC. Replace one with `database`, `services` or `apis` (typed `mockApi(...)` clients for cross-plugin RPC). A plugin that asks for a service the test did not provide fails with a message naming it, instead of receiving `undefined`.

### Principals

`callRouter({ procedure, input, as })` takes one of:

| Builder | Caller |
| --- | --- |
| `adminPrincipal()` (default) | A user holding every rule |
| `userPrincipal({ id, rules })` | A user with exactly these qualified rule ids |
| `teamPrincipal({ id, teamId, grants, creates, rules })` | A team-scoped user: no global rule, per-object team grants |
| `servicePrincipal()` | A backend-to-backend service call |
| `applicationPrincipal()` | An API application |
| `anonymousPrincipal({ rules })` | Nobody signed in, with the anonymous role's rules |

`callRouterError` resolves to the typed error a procedure raises and fails the test if the call succeeds.

## Core Utilities Reference

### createMockDb

Creates a mock Drizzle database instance with support for the most common query patterns.

**Source**: [`core/test-utils-backend/src/mock-db.ts`](https://github.com/enyineer/checkstack/blob/main/core/test-utils-backend/src/mock-db.ts)

#### Supported Query Patterns

The mock supports chainable Drizzle queries:

```typescript
import { createMockDb } from "@checkstack/test-utils-backend";

const mockDb = createMockDb();

// Chains resolve to an empty result. In your service they are ordinary queries.
await mockDb.select().from().where().orderBy().limit();
await mockDb.select().from().innerJoin().where();
await mockDb.insert().values().onConflictDoUpdate();
await mockDb.insert().values().returning();
await mockDb.update().set().where();
await mockDb.delete().where();
```

#### Basic Usage

```typescript
import { createMockDb } from "@checkstack/test-utils-backend";

test("should fetch user from database", async () => {
  const mockDb = createMockDb();
  const service = new UserService(mockDb);

  await service.getUserById("user-1");

  expect(mockDb.select).toHaveBeenCalled();
});
```

#### Returning specific rows

The default chains resolve to empty results, which is enough to assert that a query ran. To feed specific rows into the code under test, keep the query behind a small typed function or store and hand the code a fake of it. The test then stays typed end to end; nothing casts the mock:

```typescript
import { test, expect } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { createUserService, type UserStore } from "./user-service";

test("returns the user with their role", async () => {
  const store: UserStore = {
    getUserWithRole: async ({ id }) => ({ id, name: "Alice", role: "admin" }),
  };
  const service = createUserService({ store, logger: createMockLogger() });

  const result = await service.getUserWithRole({ id: "user-1" });

  expect(result).toEqual({ id: "user-1", name: "Alice", role: "admin" });
});
```

To test the SQL itself, run it against a real database with `withTestDb` in an integration test (`*.it.test.ts`, run under `CHECKSTACK_IT=1`).

#### Module Mocking

For tests that import the database module directly, use `createMockDbModule`:

```typescript
import { mock } from "bun:test";
import { createMockDbModule } from "@checkstack/test-utils-backend";

// Mock the entire database module
mock.module("./db", () => createMockDbModule());

// Now imports from './db' will use the mock
import { db } from "./db"; // This is mocked
```

---

### createMockLogger

Creates a mock logger instance with support for all standard logging levels and child logger creation.

**Source**: [`core/test-utils-backend/src/mock-logger.ts`](https://github.com/enyineer/checkstack/blob/main/core/test-utils-backend/src/mock-logger.ts)

#### Basic Usage

```typescript
import { createMockLogger } from "@checkstack/test-utils-backend";

test("should log service initialization", async () => {
  const mockLogger = createMockLogger();
  const service = new MyService(mockLogger);

  await service.initialize();

  expect(mockLogger.info).toHaveBeenCalledWith("Service initialized");
});
```

#### Child Logger Support

The mock logger's `child()` method returns another mock logger:

```typescript
test("should use child logger for component", () => {
  const mockLogger = createMockLogger();
  const service = new MyService(mockLogger);

  service.processWithComponent("data-processor");

  expect(mockLogger.child).toHaveBeenCalledWith({ component: "data-processor" });
});
```

#### Available Methods

All standard logging levels are supported:

```typescript
const logger = createMockLogger();

logger.info("Information message");
logger.debug("Debug message");
logger.warn("Warning message");
logger.error("Error message");
const childLogger = logger.child(); // another mock logger
```

#### Module Mocking

```typescript
import { mock } from "bun:test";
import { createMockLoggerModule } from "@checkstack/test-utils-backend";

mock.module("./logger", () => createMockLoggerModule());

import { rootLogger } from "./logger"; // This is mocked
```

---

### createMockFetch

Creates a mock of `coreServices.fetch`: raw calls to the HTTP handlers of another plugin on this instance. For RPC calls use `createMockRpcClient`; an external API client takes its own `fetch`, so pass it a fake one.

**Source**: [`core/test-utils-backend/src/mock-fetch.ts`](https://github.com/enyineer/checkstack/blob/main/core/test-utils-backend/src/mock-fetch.ts)

#### Plugin-Scoped Requests

The `forPlugin()` method provides shortcuts for common HTTP methods:

```typescript
test("should call catalog plugin API", async () => {
  const mockFetch = createMockFetch();
  const service = new IntegrationService(mockFetch);

  await service.getCatalogEntities();

  expect(mockFetch.forPlugin).toHaveBeenCalledWith("catalog-backend");
});
```

#### Available Methods

```typescript
const fetch = createMockFetch();

const catalogApi = fetch.forPlugin("catalog-backend");
await catalogApi.get("/entities");
await catalogApi.post("/entities", { body: data });
await catalogApi.put("/entities/123", { body: data });
await catalogApi.patch("/entities/123", { body: data });
await catalogApi.delete("/entities/123");
```

#### Customizing Responses

`forPlugin` is a typed method, so override it with `spyOn` and return a full plugin client built from the default one:

```typescript
import { test, expect, mock, spyOn } from "bun:test";
import { createMockFetch } from "@checkstack/test-utils-backend";

test("should handle API response", async () => {
  const mockFetch = createMockFetch();
  const mockData = { entities: [{ id: "1", name: "Service A" }] };

  spyOn(mockFetch, "forPlugin").mockReturnValue({
    ...mockFetch.forPlugin("catalog-backend"),
    get: mock(async () => Response.json(mockData)),
  });

  const service = new IntegrationService(mockFetch);
  const result = await service.getCatalogEntities();

  expect(result).toEqual(mockData);
});
```

For typed cross-plugin RPC calls, mock the client with `createMockRpcClient` instead (see [Mocking RPC clients](#mocking-rpc-clients)).

---

### createMockQueueManager

Creates a mock QueueManager that produces simple in-memory mock queues for testing.

**Source**: [`core/test-utils-backend/src/mock-queue-factory.ts`](https://github.com/enyineer/checkstack/blob/main/core/test-utils-backend/src/mock-queue-factory.ts)

#### Basic Usage

```typescript
import { createMockQueueManager } from "@checkstack/test-utils-backend";

test("should enqueue job", async () => {
  const mockQueueManager = createMockQueueManager();
  const queue = mockQueueManager.getQueue("my-channel");

  const jobId = await queue.enqueue({ data: { task: "process-data" } });

  expect(jobId).toBeDefined();
});
```

#### Testing Queue Consumers

```typescript
test("should process queued jobs", async () => {
  const mockQueueManager = createMockQueueManager();
  const queue = mockQueueManager.getQueue<{ task: string }>("tasks");
  const processedJobs: Array<{ task: string }> = [];

  // Register consumer
  await queue.consume({
    consumer: async (job) => {
      processedJobs.push(job.data);
    },
    options: { consumerGroup: "test-group" },
  });

  // Enqueue job (consumer is triggered immediately in mock)
  await queue.enqueue({ data: { task: "send-email" } });

  expect(processedJobs).toHaveLength(1);
  expect(processedJobs[0]).toEqual({ task: "send-email" });
});
```

#### Key Features

- **Immediate execution**: Jobs are processed synchronously when enqueued (testing-friendly)
- **Consumer groups**: Supports multiple consumer groups
- **Error handling**: Catches errors like production queues
- **Statistics**: `getStats()` returns current queue state

---

### createMockRpcContext

Creates a complete mock RPC context with all dependencies pre-configured.

**Source**: [`core/test-utils-backend/src/mock-rpc-context.ts`](https://github.com/enyineer/checkstack/blob/main/core/test-utils-backend/src/mock-rpc-context.ts)

`createMockRpcContext(overrides?: Partial<RpcContext>)` returns a full `RpcContext` (`pluginMetadata`, `db`, `logger`, `fetch`, `auth`, `queueManager`, `cacheManager`, `user`, `emitHook`, ...). Every service is a mock; `user` defaults to a user holding every rule (`accessRules: ["*"]`) and `auth.check` allows everything. Spread your overrides over it:

```typescript
import { createMockRpcContext } from "@checkstack/test-utils-backend";

const ctx = createMockRpcContext({
  user: { type: "user", id: "user-123", accessRules: ["catalog.system.read"] },
});
```

Use it directly for code that takes an `RpcContext`, such as a helper a handler calls.

#### Testing router handlers

Do not build a context and call a handler by hand: call the procedure with `callRouter` from the same package. It runs the real middleware chain (user type, access rules, `instanceAccess`) on a context built with `createMockRpcContext`, as the principal you choose:

```typescript
import { test, expect } from "bun:test";
import {
  callRouter,
  createMockLogger,
  userPrincipal,
} from "@checkstack/test-utils-backend";
import { createUserRouter } from "./router";

test("returns a user", async () => {
  const router = createUserRouter({
    store: { getUser: async ({ id }) => ({ id, name: "Alice" }) },
    logger: createMockLogger(),
  });

  const result = await callRouter({
    procedure: router.getUser,
    input: { id: "user-1" },
    as: userPrincipal({ rules: ["users.user.read"] }),
  });

  expect(result).toEqual({ id: "user-1", name: "Alice" });
});
```

To build the router through the plugin's own `init`, use `createTestPlugin` (see [Testing a whole plugin](#testing-a-whole-plugin-createtestplugin-and-callrouter)).

---

## Mocking RPC clients

`createMockRpcClient` builds an `RpcClient` from the typed APIs a test cares about. A procedure the test did not mock throws an error naming the API and the procedure, so a missing mock never hides as `undefined`.

```ts
import { createMockRpcClient, mockApi } from "@checkstack/test-utils-backend";
import { CatalogApi } from "@checkstack/catalog-common";

const rpcClient = createMockRpcClient([
  mockApi(CatalogApi, { getSystem: mock(async () => system) }),
]);
```

Use `mockClient(Api, implementation)` for a single typed client, for example the value a plugin receives under `clients` in `registerInit`. Do not cast a hand-written object `as unknown as RpcClient`.

## Other fakes

`createTestPlugin` and `callRouter` use these for you. Reach for one directly when you test a single class or function.

| Fake | What it gives you |
| --- | --- |
| `createMockSignalService()` | Records every signal: `wasSignalEmitted(id)`, `wasSignalSentToUser(id, userId)`, `getRecordedSignals()` |
| `createMockEventBus()` | An event bus in memory: `_emittedEvents` holds what was emitted, `_triggerBroadcast({ hook, payload })` delivers an event |
| `createFakeAuth({ inheritance?, anonymousRules? })` | An auth service that decides with the real access rules over grants you set with `setTeams`, `setTuples`, `setCreator` and `setLinks` |
| `createCallContext({ principal, context? })` | The `RpcContext` that `callRouter` runs a call with, for a function that takes the context itself |
| `createFakeVerificationService()` | Verification codes in memory; `issued` holds the plain codes a message would carry |
| `createRecordingProxy({ record })` | A stand-in that accepts any call and reports each registration. For tools that load a plugin only to see what it registers; in a test prefer the typed fakes |

```ts
import { expect, it } from "bun:test";
import { createCallContext, createMockSignalService, userPrincipal } from "@checkstack/test-utils-backend";

it("tells the user about the new item", async () => {
  const signals = createMockSignalService();
  const context = createCallContext({ principal: userPrincipal({ id: "user-1" }) });

  await notifyCreator({ signals, context });

  expect(signals.wasSignalSentToUser("widget.item.created", "user-1")).toBe(true);
});
```

## Tests that run real scripts

A script is refused while no sandbox policy is registered, which the platform does at startup. Call `useTestScriptSandbox()` once in a test file (or a `describe`) that runs one. It registers the shipped policy for the tests in it, and lets a machine without the sandbox tools run the scripts with the protection it has.

```ts
import { useTestScriptSandbox } from "@checkstack/test-utils-backend";

useTestScriptSandbox();
```

## Common Usage Patterns

### Pattern 1: Testing Services with Database Dependencies

```typescript
import { describe, test, expect } from "bun:test";
import { createMockDb, createMockLogger } from "@checkstack/test-utils-backend";
import { UserService } from "./user-service";

describe("UserService", () => {
  test("should create new user", async () => {
    const mockDb = createMockDb();
    const mockLogger = createMockLogger();
    const service = new UserService(mockDb, mockLogger);

    await service.createUser({ name: "Alice", email: "alice@example.com" });

    expect(mockDb.insert).toHaveBeenCalled();
    expect(mockLogger.info).toHaveBeenCalledWith("User created");
  });
});
```

### Pattern 2: Testing routers through the middleware

```typescript
import { test, expect } from "bun:test";
import {
  callRouter,
  callRouterError,
  createMockDb,
  createMockLogger,
  userPrincipal,
} from "@checkstack/test-utils-backend";
import { createUserRouter } from "./router";

test("creates a user for a caller holding the manage rule", async () => {
  const db = createMockDb();
  const router = createUserRouter({ db, logger: createMockLogger() });

  await callRouter({
    procedure: router.createUser,
    input: { name: "Bob", email: "bob@example.com" },
    as: userPrincipal({ rules: ["users.user.manage"] }),
  });

  expect(db.insert).toHaveBeenCalled();
});

test("refuses a caller without the rule", async () => {
  const router = createUserRouter({ db: createMockDb(), logger: createMockLogger() });

  const error = await callRouterError({
    procedure: router.createUser,
    input: { name: "Bob", email: "bob@example.com" },
    as: userPrincipal({ rules: [] }),
  });

  expect(error).toMatchObject({ code: "FORBIDDEN" });
});
```

### Pattern 3: Testing Inter-Plugin Communication

Cross-plugin calls go through typed RPC clients; mock them with `createMockRpcClient` and `mockApi`:

```typescript
import { test, expect, mock } from "bun:test";
import { createMockRpcClient, mockApi } from "@checkstack/test-utils-backend";
import { CatalogApi } from "@checkstack/catalog-common";
import { createCatalogIntegration } from "./catalog-integration";

test("reads a system from the catalog plugin", async () => {
  const getSystem = mock(async () => system);
  const rpcClient = createMockRpcClient([mockApi(CatalogApi, { getSystem })]);

  const integration = createCatalogIntegration({ rpcClient });
  const result = await integration.describeSystem({ systemId: system.id });

  expect(getSystem).toHaveBeenCalled();
  expect(result.name).toBe(system.name);
});
```

`system` stands for a fixture typed from the catalog's system schema.

### Pattern 4: Testing Queue Consumers

```typescript
import { test, expect } from "bun:test";
import { createMockQueueManager, createMockLogger } from "@checkstack/test-utils-backend";
import { EmailWorker } from "./email-worker";

test("should process email jobs", async () => {
  const mockQueueManager = createMockQueueManager();
  const mockLogger = createMockLogger();
  const worker = new EmailWorker(mockQueueManager, mockLogger);

  const queue = mockQueueManager.getQueue<{ to: string; subject: string }>("emails");
  const sentEmails: Array<{ to: string; subject: string }> = [];

  await queue.consume({
    consumer: async (job) => {
      sentEmails.push(job.data);
    },
    options: { consumerGroup: "test-group" },
  });

  await queue.enqueue({ data: { to: "user@example.com", subject: "Test" } });

  expect(sentEmails).toHaveLength(1);
  expect(sentEmails[0].to).toBe("user@example.com");
});
```

### Pattern 5: Testing with Child Loggers

```typescript
import { test, expect } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { MultiStepProcessor } from "./processor";

test("should use child loggers for each step", async () => {
  const mockLogger = createMockLogger();
  const processor = new MultiStepProcessor(mockLogger);

  await processor.run();

  expect(mockLogger.child).toHaveBeenCalledWith({ step: "validate" });
  expect(mockLogger.child).toHaveBeenCalledWith({ step: "transform" });
  expect(mockLogger.child).toHaveBeenCalledWith({ step: "save" });
});
```

---

## Best Practices

### 1. Always Use Centralized Utilities

**❌ Bad**: Recreating mocks locally

```typescript
// DON'T DO THIS
const mockDb = {
  select: mock(() => ({ from: mock(() => Promise.resolve([])) })),
  insert: mock(() => ({ values: mock(() => Promise.resolve()) })),
};
```

**✅ Good**: Import from test utilities

```typescript
import { createMockDb } from "@checkstack/test-utils-backend";

const mockDb = createMockDb();
```

### 2. Import the module under test, not an entry point

A package's `index.ts` registers the plugin and pulls in everything it needs. Import the file that holds the code instead:

```typescript
import { createMockQueueManager } from "@checkstack/test-utils-backend";
import { WidgetService } from "./service"; // not from "./index"
```

To test the registration itself, use `createTestPlugin({ plugin })`.

### 3. Use Module Mocking for Integration Tests

When testing code that imports modules directly:

```typescript
import { mock } from "bun:test";
import { createMockDbModule } from "@checkstack/test-utils-backend";

// Mock the module before importing the code under test
mock.module("./db", () => createMockDbModule());

// Now this import will use the mock
import { myServiceThatImportsDb } from "./my-service";
```

### 4. Fake your own seams, not Drizzle chains

Start with the default mocks and assert on calls. When the code needs specific data, inject a typed fake of your own store or client (see [Returning specific rows](#returning-specific-rows)) rather than rebuilding a query chain.

### 5. Test Asynchronous Operations Properly

Always `await` async operations in tests:

```typescript
test("should process async operation", async () => {
  const service = new MyService(mockDb);
  
  // ✅ Await the operation
  await service.processAsync();
  
  expect(mockDb.insert).toHaveBeenCalled();
});
```

### 6. Never cast a mock

Do not silence a type error with `as any` or a cast to an erased type: the error usually means the fake no longer matches the real shape. Type the fake from the real interface (`const store: UserStore = { ... }`), use `spyOn(object, "method").mockReturnValue(...)` with a value of the method's return type, or use the typed builders (`mockApi`, `mockClient`).

---

## Troubleshooting

### "Cannot read property 'from' of undefined"

**Problem**: The mock chain is broken.

**Solution**: Ensure you're using `createMockDb()` and not manually creating partial mocks:

```typescript
// ✅ Correct
const mockDb = createMockDb();

// ❌ Incorrect
const partialDb = { select: mock() };
```

### "Module evaluation triggered database connection"

**Problem**: Side-effect poisoning from importing production code.

**Solution**: Use module mocking or import directly from sub-paths:

```typescript
// Option 1: Module mocking
mock.module("./db", () => createMockDbModule());

// Option 2: Direct imports (no side effects)
import { MyClass } from "./my-class"; // Not from index
```

### "Mock not being called as expected"

**Problem**: The code under test does not reach the mock you assert on.

**Solution**: Check that the code receives the instance you created (constructor or factory argument, or `createTestPlugin({ database })`), and that you `await` the call before asserting.

### "Type error when using createMockRpcContext"

**Problem**: An override does not match `RpcContext`.

**Solution**: Pass a value of the real type. A user is a discriminated union on `type`:

```typescript
const ctx = createMockRpcContext({
  user: { type: "user", id: "1", accessRules: [] },
});
```

### "Queue consumer not being called"

**Problem**: The mock queue processes jobs immediately and synchronously.

**Solution**: Remember that `createMockQueueManager` executes consumers immediately when jobs are enqueued:

```typescript
const queue = mockQueueManager.getQueue<{ data: string }>("test");
const results: Array<{ data: string }> = [];

// Register consumer first
await queue.consume({
  consumer: async (job) => {
    results.push(job.data);
  },
  options: { consumerGroup: "test" },
});

// Then enqueue (triggers consumer immediately)
await queue.enqueue({ data: { data: "test" } });

// Results available immediately (no need to wait)
expect(results).toHaveLength(1);
```

---

## Summary

The Checkstack backend test utilities provide:

- **Comprehensive mocking** for all core services (DB, Logger, Fetch, Queue, RPC)
- **Chainable interfaces** that match production behavior
- **Zero configuration** with sensible defaults
- **Side-effect-free** execution to keep tests fast and reliable
- **Centralized maintenance** for consistency across the codebase

Always use these utilities from their dedicated package (`@checkstack/test-utils-backend`) to ensure clean, maintainable, and reliable tests.

For reference implementations, see:
- [`createMockDb`](https://github.com/enyineer/checkstack/blob/main/core/test-utils-backend/src/mock-db.ts)
- [`createMockLogger`](https://github.com/enyineer/checkstack/blob/main/core/test-utils-backend/src/mock-logger.ts)
- [`createMockFetch`](https://github.com/enyineer/checkstack/blob/main/core/test-utils-backend/src/mock-fetch.ts)
- [`createMockQueueManager`](https://github.com/enyineer/checkstack/blob/main/core/test-utils-backend/src/mock-queue-factory.ts)
- [`createMockRpcContext`](https://github.com/enyineer/checkstack/blob/main/core/test-utils-backend/src/mock-rpc-context.ts)
