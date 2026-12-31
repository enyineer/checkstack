---
title: "Signals"
description: "Real-time push-based signals across packages backed by a WebSocket transport, with automatic query invalidation."
---

A signal tells open browsers that something changed, so they load it again. Your backend sends it after a write, and every query of your plugin that is on screen refetches by itself. You define the signal once in your common package and rarely write frontend code for it.

## Packages

| Package | Purpose |
|---------|---------|
| `@checkstack/signal-common` | Shared types, `Signal` interface, `createSignal()` factory |
| `@checkstack/signal-backend` | `SignalServiceImpl`, WebSocket handler for Bun |
| `@checkstack/signal-frontend` | React `SignalProvider`, `useSignal()`, `useSubscribeAllSignals()` |
| `@checkstack/frontend` | `SignalAutoInvalidator` (mounted once near `QueryClientProvider`) |

## Define a signal

Signals are defined in `-common` packages using `createSignal()`. The factory takes one object: your plugin metadata as `plugin`, a local `id`, a `scope`, and the Zod `payloadSchema`. The full signal id is `${pluginId}.${id}`, and the resulting `Signal` carries a `pluginId` field.

```typescript
import { createSignal } from "@checkstack/signal-common";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata"; // pluginId: "notification"

export const NOTIFICATION_RECEIVED = createSignal({
  plugin: pluginMetadata,
  id: "received",
  scope: "plugin",
  payloadSchema: z.object({
    id: z.string(),
    title: z.string(),
    body: z.string(),
    importance: z.enum(["info", "warning", "critical"]),
  }),
});
// → { id: "notification.received", pluginId: "notification", payloadSchema: ... }
```

### Scope and automatic invalidation

`scope` is required. It tells the frontend how narrowly to refetch, and the backend sends the resulting `resourceKey` in the signal envelope, so there is no per-plugin registry on the frontend.

- `scope: "plugin"` refetches every query of the plugin.
- `scope: { resourceKey: (payload) => payload.systemId }` is about one resource: detail queries of that resource refetch, and so do list queries. A query counts as a list query when its input contains no resource id, or when the query opts in with `signalScope: "plugin"` in its `useGatedQuery` options.

Forgetting to choose is a type error, not a silent blanket invalidation.

### Broadcasting from a procedure

A mutation that always announces itself declares it in `meta.emits`; the framework broadcasts after the handler succeeds and a failed broadcast never fails the call.

```typescript
import { emitsSignal } from "@checkstack/signal-common";

updateSatellite: proc({
  userType: "authenticated",
  access: [satelliteAccess.satellite.manage],
  instanceAccess: { by: "id", idParam: "id" },
  ai: { label: "Update satellite", effect: "mutate", description: "Change a satellite." },
  emits: emitsSignal({
    signal: SATELLITE_CONFIG_CHANGED,
    payload: ({ output }: { input: unknown; output: { id: string } }) => ({
      satelliteId: output.id,
    }),
  }),
}),
```

`emits: SIGNAL` (no helper) builds the payload from the output merged over the input. Keep a manual `signalService.broadcast` for events no call causes (a heartbeat, a check result) or that depend on conditions inside the handler.

### Signal ids

The full id is always `${pluginId}.${id}`. Write the local id in lower case, with dots and underscores:

- `notification.received`
- `healthcheck.run.completed`
- `healthcheck.system.status_changed`
- `dependency.warnings.changed`

> **Don't hand-roll signal ids.** Always use `createSignal({...})`. The id and `pluginId` field are what the auto-invalidator routes on; off-convention ids would break invalidation silently.

### Signals and anonymous visitors

A broadcast reaches **anonymous** sockets only when the signal declares the rule a reader needs (`accessRule`) and the Anonymous role holds it (or the matching manage rule). A signal without `accessRule` never reaches anonymous visitors, whatever its payload. Signed-in sockets receive every broadcast.

An anonymous socket is only told that something changed: `signalId`, `pluginId` and `timestamp`, without `payload` and `resourceKey`. The role's rule says nothing about the one object a payload names, which its team may keep private. The queries of the page refresh through the API, which checks that. `useSignal` callbacks do not run for these visitors.

Declare the read rule of the data the payload describes:

```typescript
import { createSignal } from "@checkstack/signal-common";
import { healthCheckAccess } from "./access";

export const HEALTH_CHECK_RUN_COMPLETED = createSignal({
  plugin: pluginMetadata,
  id: "run.completed",
  // Guests get live runs only after an admin grants this rule to the Anonymous role.
  accessRule: healthCheckAccess.status,
  payloadSchema: z.object({ systemId: z.string(), configurationId: z.string() }),
  scope: { resourceKey: ({ systemId }) => systemId },
});
```

> [!WARNING]
> `broadcast` reaches every signed-in user, whatever their access. `accessRule` limits anonymous visitors only. Put ids in the payload, never names, titles, statuses or values: a person who may not read the object still receives them. To reach only the people who may read an object, use [`sendToAuthorizedUsers`](#to-the-users-who-may-read-an-object). `scripts/signal-payloads.test.ts` fails on a payload field that holds a name, a text, a status or a measured value.

Each pod decides for its own anonymous sockets (anonymous sockets join `signals:broadcast:anonymous`, signed-in ones `signals:broadcast`), reading the Anonymous role's rules from the shared platform cache only while an anonymous socket is open. If the rules cannot be read, the signal is not sent to anonymous sockets (fail closed).

### Signals of the platform

The host announces installed and removed plugins with `PLUGIN_INSTALLED` and `PLUGIN_DEREGISTERED`, defined in `@checkstack/signal-common/host` under the synthetic pluginId `"core"`. A plugin does not listen to them: the app loads and unloads plugins itself. No plugin may register itself with the `core` pluginId.

## Send from the backend

### Get the signal service

The `SignalService` is available via `coreServices`:

```typescript
import { coreServices } from "@checkstack/backend-api";

env.registerInit({
  schema,
  deps: { rpc: coreServices.rpc, signalService: coreServices.signalService },
  init: async ({ database, rpc, signalService }) => {
    rpc.registerRouter({
      contract: widgetContract,
      router: createRouter({ database, signalService }),
    });
  },
});
```

### Send

The broadcast / sendToUser / sendToUsers / sendToAuthorizedUsers methods all read `signal.pluginId` and put it on the wire envelope automatically. Plugin code does not need to think about it.

> [!IMPORTANT]
> Signals are best-effort and **never throw**. A signal is a UI convenience (a
> live nudge so clients refresh sooner); the authoritative data is already in
> the database by the time a mutation broadcasts. `SignalService` therefore
> catches and logs any transport failure internally rather than propagating it,
> so a transient event-bus/queue outage can never turn a committed write into a
> client-visible error. You do **not** need to wrap a post-write
> `signalService.*` call in `try/catch`; if a send fails the client simply
> misses one nudge and reconciles on its next fetch. This mirrors
> `createCachedScope`, which makes cache invalidation non-throwing the same way.
> Side effects that must be durable (driving an automation, enqueueing a job)
> are NOT signals - use the event/hook or queue APIs, which surface failures.

#### Broadcast to everyone

```typescript
import { WIDGET_CHANGED } from "@acme/widget-common";

// Every signed-in browser receives this, so the payload carries ids only
await signalService.broadcast({
  signal: WIDGET_CHANGED,
  payload: { widgetId },
});
```

#### To one user

```typescript
import { NOTIFICATION_RECEIVED } from "@checkstack/notification-common";

// Only this user's connections receive it
await signalService.sendToUser({
  signal: NOTIFICATION_RECEIVED,
  userId,
  payload: {
    id: notificationId,
    title: "New message",
    body: "You have a new notification",
    importance: "info",
  },
});
```

#### To several users

```typescript
await signalService.sendToUsers({
  signal: NOTIFICATION_RECEIVED,
  userIds: [user1, user2],
  payload: {
    id: notificationId,
    title: "Team alert",
    body: "Important update for the team",
    importance: "warning",
  },
});
```

#### To the users who may read an object

For sensitive signals that should only reach users with specific access rules:

```mermaid
sequenceDiagram
    participant Plugin as Backend Plugin
    participant Signal as SignalService
    participant Auth as AuthApi (RPC)
    participant WS as WebSocket

    Plugin->>Signal: sendToAuthorizedUsers({ signal, userIds, payload, accessRule, resourceId })
    Signal->>Auth: filterUsersByAccessRule(userIds, accessRule, resourceId)
    Auth-->>Signal: authorizedUserIds[]
    Signal->>WS: sendToUsers({ signal, userIds: authorizedUserIds, payload })
```

```typescript
import { WIDGET_CHANGED, widgetAccess } from "@acme/widget-common";

// Only users who may read THIS widget receive the signal
await signalService.sendToAuthorizedUsers({
  signal: WIDGET_CHANGED,
  userIds: watcherIds,
  payload: { widgetId },
  accessRule: widgetAccess.widget.read,
  resourceId: widgetId,
});
```

> [!IMPORTANT]
> Pass `resourceId` whenever the payload is about one object. The check is then the one the API makes for that object: people who read it through a team role get the signal, and a private object is not announced to people who only hold the rule globally. Without `resourceId` only people who hold the rule through a role get it.

## Use in the frontend

### SignalProvider + SignalAutoInvalidator

`SignalProvider` opens a single shared WebSocket; `SignalAutoInvalidator` is mounted once inside it (and inside `QueryClientProvider`). The auto-invalidator subscribes to **every** incoming signal and invalidates the queries of its plugin (`[[pluginId]]`) on the React Query client, narrowed to one resource when the signal has a [`resourceKey`](#scope-and-automatic-invalidation). Both are wired in `core/frontend/src/App.tsx` and you should not need to change them.

```tsx
// core/frontend/src/App.tsx (excerpt)
<QueryClientProvider client={queryClient}>
  <ApiProvider registry={apiRegistry}>
    <OrpcQueryProvider>
      <SessionProvider>
        <SignalProvider backendUrl={baseUrl}>
          <SignalAutoInvalidator />
          {/* ...rest of app */}
        </SignalProvider>
      </SessionProvider>
    </OrpcQueryProvider>
  </ApiProvider>
</QueryClientProvider>
```

### Default behavior: do nothing

For typical "I want my data to update when something changes" cases, plugin code does **not** need to subscribe to signals. Just write a normal `useGatedQuery`:

```tsx
const anomalies = anomalyClient.getAnomalies.useGatedQuery({ systemId });
```

When the backend broadcasts `anomaly.state_changed`, the auto-invalidator invalidates the anomaly queries it is about, and React Query refetches whatever is currently mounted. No `useSignal` call needed.

### Cross-plugin reactivity: `ForeignSignalsSlot`

Sometimes one plugin's data depends on another plugin's signal. The classic example is the dependency map: dependency queries embed system health, so they must refetch when `healthcheck.system.status_changed` fires. Contribute it to `ForeignSignalsSlot` from your plugin's `extensions`:

```tsx
// core/dependency-frontend/src/index.tsx
import {
  createFrontendPlugin,
  extensionScope,
  ForeignSignalsSlot,
} from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/dependency-common";
import { SYSTEM_STATUS_CHANGED } from "@checkstack/healthcheck-common";

const ext = extensionScope({ plugin: pluginMetadata }); // pluginId: "dependency"

export default createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [
    // SYSTEM_STATUS_CHANGED is owned by `healthcheck`. Listing it here means
    // [["dependency"]] queries will ALSO be invalidated when it fires.
    // Same-plugin signals (DEPENDENCY_*) must NOT be listed: they are
    // auto-invalidated already.
    ext.metadata(ForeignSignalsSlot, {
      id: "foreign-signals",
      metadata: { signals: [SYSTEM_STATUS_CHANGED] },
    }),
  ],
  // ...routes, apis
});
```

Rules:
- **Pass actual `Signal` objects, not strings.** This stays type-safe through refactors.
- **Do not list your own signals.** They are auto-invalidated; listing them here would no-op (still gets invalidated once) but adds noise.
- **Use only when needed.** If your plugin's queries don't embed another plugin's data, you do not need a `ForeignSignalsSlot` contribution.

`ForeignSignalsSlot` contributions are picked up immediately when a plugin is registered - including dynamically-loaded plugins via `PLUGIN_INSTALLED`.

### `useSignal` - for genuine UI state, not for refetching

`useSignal` still exists, but use it only when you need to do **something other than invalidate a query**. Concretely:
- Append to an in-memory event log (e.g. dashboard activity terminal).
- Update transient UI state that is not derivable from a query.
- Trigger a side effect (toast, animation, scroll).

```tsx
import { useSignal } from "@checkstack/signal-frontend";
import { HEALTH_CHECK_RUN_COMPLETED } from "@checkstack/healthcheck-common";

useSignal(HEALTH_CHECK_RUN_COMPLETED, ({ systemId, configurationId, environmentId }) => {
  // The payload says which check ran where, by id. The names and the status
  // come from a gated query, so a run the viewer may not see is left out.
  setRuns((prev) =>
    [{ systemId, configurationId, environmentId, receivedAt: new Date() }, ...prev].slice(0, MAX_RUNS),
  );
});
```

> [!NOTE]
> `healthcheck.run.completed` carries `environmentId` only when the run was for
> a specific environment.

> **If your handler body is just `refetch()` or `usePluginQueryInvalidation()`, delete the handler.** The auto-invalidator already does it.

### `useSubscribeAllSignals` - for advanced wildcard subscriptions

`useSubscribeAllSignals` fires for every incoming signal with `{ signalId, pluginId, payload, resourceKey }`. It's used by `SignalAutoInvalidator` itself and is exported for niche cases (e.g. an admin debug page that prints every signal). Avoid it in normal plugin code.

### `useSignalConnection`

Check connection status:

```tsx
import { useSignalConnection } from "@checkstack/signal-frontend";

function ConnectionIndicator() {
  const { isConnected } = useSignalConnection();
  return (
    <div className={isConnected ? "text-green-500" : "text-red-500"}>
      {isConnected ? "Connected" : "Disconnected"}
    </div>
  );
}
```

## WebSocket protocol

### Endpoint

```text
ws://{backend-url}/api/signals/ws
```

### Authentication

- **Anonymous connections allowed** - receive only the broadcasts whose signal declares an `accessRule` the Anonymous role holds (see below). A signal without one never reaches them.
- **Authenticated connections** - receive every broadcast + private user channel
- Authentication uses the session cookie (same as HTTP requests)
- A page can connect only from the address Checkstack is served on or from an origin the HTTP API allows (`BASE_URL`, a custom domain, the dev server). Any other `Origin` gets a `403`. A client that sends no `Origin` header is not affected.
- A signed-in connection is checked again every two minutes, and at once on every instance when sign-ins are revoked (`coreHooks.signInsRevoked`). When the person is no longer signed in, the server closes it with code `1008`. The client then connects again as a visitor.

### Closing and reconnecting

When a backend pod shuts down (a rolling deploy) it sends a WebSocket close frame with code `1001` ("going away") on every open signal socket. A client must treat `1001` as a planned restart: reconnect right away, with a little random jitter, and do not count it as a failed attempt. `SignalProvider` does this; any other close reconnects with exponential backoff (1s, 2s, 4s, up to 30s).

```ts
import { computeReconnect } from "./reconnect-delay.logic";

let attempts = 0;
ws.addEventListener("close", (event) => {
  const { delayMs, nextAttempts } = computeReconnect({
    attempts,
    closeCode: event.code, // 1001: reconnect within one second, backoff stays reset
  });
  attempts = nextAttempts;
  setTimeout(connect, delayMs);
});
```

`SignalProvider` keeps this logic in `openSignalConnection` (`core/signal-frontend/src/signal-connection.ts`). It opens the first socket on the next task, so React's StrictMode mount, unmount and mount in development opens one socket, not two. Disposing a socket that is still connecting closes it once it opens instead of aborting the handshake, which the browser would log as "WebSocket is closed before the connection is established". Render `SignalProvider` above `PlaceholderApiBoundary`: the boundary remounts everything below it when the auth plugin replaces the placeholder AccessApi, and `scripts/placeholder-api-boundary.test.ts` fails when a connection-opening provider sits below it.

### Catching up after an interruption

Signals are not stored, so a browser misses those sent while it was not connected. When the connection is back, the app invalidates the queries of every plugin with data on the page and compares the loaded plugins with the server's list. A component that keeps data from signals outside a query does the same with `useSignalReconnected`:

```tsx
import { useSignalReconnected } from "@checkstack/signal-frontend";

useSignalReconnected(() => {
  setEntries([]);
});
```

### Message types

#### Server to client

| Type | Description |
|------|-------------|
| `connected` | Connection confirmed, `userId` is `"anonymous"` for a visitor who is not signed in |
| `signal` | Signal payload - `signalId`, `pluginId`, `payload`, `timestamp`, and `resourceKey` when it is about one resource. Without `payload` and `resourceKey` for a visitor who is not signed in |
| `pong` | Response to client ping |
| `error` | Error message |

#### Client to server

| Type | Description |
|------|-------------|
| `ping` | Keepalive ping |

### Example messages

```json
// Server: Connection confirmed
{ "type": "connected", "userId": "user-123" }

// Server: a signal, with the plugin it belongs to
{
  "type": "signal",
  "signalId": "notification.received",
  "pluginId": "notification",
  "payload": { "id": "n-1", "title": "Hello" },
  "timestamp": "2024-01-15T12:00:00Z"
}
```

## Several instances

The Signal Service uses the EventBus for coordination across backend instances:

```mermaid
graph TB
    subgraph "Backend Instance 1"
        P1[Plugin] --> SS1[SignalService]
        SS1 --> EB1[EventBus]
        WSH1[WebSocket Handler] --> C1[Clients]
    end

    subgraph "Backend Instance 2"
        WSH2[WebSocket Handler] --> C2[Clients]
        EB2[EventBus]
    end

    EB1 <--> Q[(Queue/Redis)]
    Q <--> EB2
    EB2 --> WSH2
```

When a signal is emitted:
1. `SignalService.sendToUser({ ... })` emits to EventBus
2. EventBus broadcasts via the queue system
3. All backend instances receive the event
4. Each instance's WebSocket handler publishes to local clients

## Channels

Bun's native pub/sub is used for efficient routing:

| Channel | Pattern | Purpose |
|---------|---------|---------|
| `signals:broadcast` | Every signed-in client | All broadcasts |
| `signals:broadcast:anonymous` | Every client that is not signed in | Broadcasts whose `accessRule` the Anonymous role holds, without their content |
| `signals:user:{userId}` | Per-user subscription | Private notifications |

## Good practice

### Define signals in the common package

Keep signal definitions in the `-common` package so both backend and frontend can import them:

```text
core/notification-common/src/signals.ts   # Define here
core/notification-backend/src/service.ts  # Emit here
core/notification-frontend/src/...        # Consume only if you need UI side-effects
```

### Trust the auto-invalidator

For "data should refresh when X changes" cases, just keep the relevant signals firing on the backend and write normal queries on the frontend. Do not add `useSignal` handlers that only call `refetch()` or `usePluginQueryInvalidation()` - they are noise that the auto-invalidator covers automatically.

### Prefer specific signals

Prefer multiple specific signals over one generic signal:

```typescript
// ✅ Good
const NOTIFICATION_RECEIVED = createSignal({
  plugin: pluginMetadata,
  id: "received",
  payloadSchema: z.object({ notificationId: z.string() }),
  scope: "plugin",
});
const NOTIFICATION_READ = createSignal({
  plugin: pluginMetadata,
  id: "read",
  payloadSchema: z.object({ notificationId: z.string() }),
  scope: "plugin",
});

// ❌ Avoid
const NOTIFICATION_EVENT = createSignal({
  plugin: pluginMetadata,
  id: "event",
  payloadSchema: z.object({ type: z.enum(["received", "read"]), notificationId: z.string() }),
  scope: "plugin",
});
```

### Use `ForeignSignalsSlot` sparingly

If your plugin's queries truly embed data owned by another plugin (e.g. dependency map embedding system health), contribute to `ForeignSignalsSlot`. Don't use it as a hammer - most of the time, each plugin's data is independent.

### Do not wait for a signal

Use `void` to emit signals without blocking:

```typescript
if (signalService) {
  void signalService.sendToUser({
    signal: NOTIFICATION_RECEIVED,
    userId,
    payload,
  });
}
```

## Debugging

### Backend logs

Set log level to `debug` to see signal emissions:

```text
DEBUG Sending signal notification.received to user user-123
DEBUG Relayed signal notification.received to user user-123
```

### In the browser

- Network tab → WS filter → `/api/signals/ws` to inspect the WebSocket frames (each `signal` message includes `signalId` and `pluginId`).
- React Query Devtools → watch the `[[pluginId]]` queries flip to "fetching" the moment a signal arrives.

## Test it

`createMockSignalService` records what your code sends:

```ts
import { expect, it } from "bun:test";
import { createMockSignalService } from "@checkstack/test-utils-backend";

it("announces a renamed widget", async () => {
  const signalService = createMockSignalService();
  await createWidgetService({ repository: fakeRepository(), signalService }).rename({
    id: "w1",
    name: "New",
  });
  expect(signalService.getRecordedSignalsById(WIDGET_CHANGED.id)[0]?.payload).toEqual({
    widgetId: "w1",
  });
});
```

A plugin under `createTestPlugin` gets the same mock.

## API reference

### signal-common

```typescript
// Create a typed signal. Its full id is `${pluginId}.${id}`.
function createSignal<T>(props: {
  plugin: Pick<PluginMetadata, "pluginId">;
  id: string;
  payloadSchema: z.ZodType<T>;
  /** How the frontend narrows its cache invalidation. */
  scope: "plugin" | { resourceKey: (payload: T) => string | undefined };
  /** Lets anonymous sockets that hold this rule receive the signal. */
  accessRule?: SignalAccessRule;
}): Signal<T>;

interface Signal<T> {
  id: string;
  pluginId: string;
  payloadSchema: z.ZodType<T>;
  accessRule?: SignalAccessRule;
  resourceKey?: (payload: unknown) => string | undefined;
}

// What travels between instances
interface SignalMessage<T> {
  signalId: string;
  pluginId: string;
  payload: T;
  timestamp: string;
  resourceKey?: string;
  accessRule?: SignalAccessRule; // never sent to a browser
}

// SignalService interface
interface SignalService {
  broadcast<T>(args: { signal: Signal<T>; payload: T }): Promise<void>;
  sendToUser<T>(args: { signal: Signal<T>; userId: string; payload: T }): Promise<void>;
  sendToUsers<T>(args: { signal: Signal<T>; userIds: string[]; payload: T }): Promise<void>;
  sendToAuthorizedUsers<T>(args: {
    signal: Signal<T>;
    userIds: string[];
    payload: T;
    accessRule: AccessRule;
    /** The object the payload is about. */
    resourceId?: string;
  }): Promise<void>;
}
```

### signal-frontend

```typescript
// Provider component (mounts the WebSocket)
interface SignalProviderProps {
  children: React.ReactNode;
  backendUrl?: string;
}
declare const SignalProvider: React.FC<SignalProviderProps>;

// Subscribe to a single typed signal: use ONLY for non-cache UI side-effects.
function useSignal<T>(
  signal: Signal<T>,
  callback: (payload: T) => void,
): void;

// Subscribe to ALL incoming signals (advanced; used by the auto-invalidator).
type SignalAllCallback = (props: {
  signalId: string;
  pluginId: string;
  payload: unknown;
  resourceKey?: string;
}) => void;

function useSubscribeAllSignals(callback: SignalAllCallback): void;

// Connection status
function useSignalConnection(): { isConnected: boolean };
```

### frontend-api

```typescript
// Cross-plugin reactivity is a slot, not a field of FrontendPlugin.
interface ForeignSignalsMetadata extends SlotOrdering {
  /**
   * Foreign signals that should ALSO invalidate the contributing plugin's
   * [[pluginId]] cache when received. Same-plugin signals are auto-invalidated
   * and must NOT be listed here.
   */
  signals: readonly Signal<unknown>[];
}
const ForeignSignalsSlot: SlotDefinition<undefined, ForeignSignalsMetadata>; // "core.signals.foreign"
```

## Next steps

- [Queue system](/checkstack/developer-guide/backend/queue-system/) - EventBus and multi-instance coordination
- [Backend plugins](/checkstack/developer-guide/backend/plugins/) - Plugin architecture
- [Frontend plugins](/checkstack/developer-guide/frontend/plugins/) - React integration patterns
