---
title: "Display names for ids"
description: "Every plugin-defined id needs a required, plugin-defined display name, and the UI shows it through the display-name registry instead of the raw id."
---

A user never reads `metricstream.metric-window` or `healthcheck-http.http`. Every id a plugin defines (a collector, a strategy, a trigger, an action, a problem kind, a resource type, an access rule, a widget, a data source, a plugin itself) carries a **required** human name, and the UI resolves that name through the display-name registry. This page is the contract for plugin authors.

## The rule

1. **Names are required in the interface.** Every definition interface declares `label` as a non-optional field (a `Text`, so it can be a plain string or a message reference). There is no fallback to the id: a plugin that omits the name does not compile.
2. **Plugins have a title.** `definePluginMetadata({ pluginId, title })` names the plugin ("Metric streams"). The title is what owner badges, capability groups and the role matrix show. `scripts/display-name-required.test.ts` fails a plugin that ships without one.
3. **The UI never prints an id as a label.** Use `<DefinitionName namespace id />` or `useDefinitionName(s)` from `@checkstack/ui`. While the name loads it shows a skeleton; when the definition is gone it says "Unknown {noun}". The id appears only in a tooltip.
4. **No names guessed from ids.** `resourceType.split(".").at(-1)` or `id ?? fallbackId` is a bug: the `checkstack/no-raw-id-display` lint rule rejects it.

> [!IMPORTANT]
> The required-name rule is enforced at four layers: the TypeScript interface, the registry conformance test (`scripts/display-name-required.test.ts` records every registration and fails on an empty name or one equal to the id), the lint rule, and the E2E id-leak scanner, which fails a test when a page shows `<loadedPluginId>.<slug>` text.

## Owning a namespace

The plugin that owns a kind of definition registers ONE namespace for it. Lookups are batched per namespace and deduplicated by react-query. A second plugin registering the same namespace throws at startup, so start a namespace of your own with your plugin id (`"acme-widgets.widgetType"`). Leave an id you cannot resolve out of the result: the UI then says "Unknown trigger".

```ts
export default createFrontendPlugin({
  metadata: pluginMetadata,
  displayNames: [
    {
      namespace: "automationTrigger",
      noun: "trigger", // required: "Unknown trigger"
      resolve: async ({ ids, client }) => {
        const triggers = await client(AutomationApi).listTriggers.call({});
        const wanted = new Set(ids);
        return Object.fromEntries(
          triggers
            .filter((trigger) => wanted.has(trigger.qualifiedId))
            .map((trigger) => [trigger.qualifiedId, trigger.displayName]),
        );
      },
    },
  ],
});
```

Render the name anywhere an id would have been shown:

```tsx
<DefinitionName namespace="automationTrigger" id={run.triggerId} />
```

## Namespaces in the platform

| Namespace | Owner | Resolves |
| --- | --- | --- |
| `plugin` | pluginmanager-frontend | a plugin id to the plugin's title (owner badges) |
| `automationTrigger` | automation-frontend | a qualified trigger id to its display name |
| `automationAction` | automation-frontend | a qualified action id to its display name |
| `artifactType` | automation-frontend | a run artifact type to its display name |
| `notificationStrategy` | notification-frontend | a delivery strategy id to its channel name |
| `authProvider` | auth-frontend | a sign-in provider id to its label |
| `resourceType` | auth-frontend | a qualified resource type to its noun ("System") |
| `accessRule` | auth-frontend | a qualified access rule id to its description |
| `collector` | healthcheck-frontend | a qualified collector id to its name |
| `healthCheckStrategy` | healthcheck-frontend | a qualified strategy id to its name |
| `resultField` | healthcheck-frontend | a field of a collector's result to its label |
| `problemKind` | problems-frontend | a problem kind id to its name |
| `telemetrySourceType` | telemetry-frontend | a telemetry source type id to its name |

Every `plugin`-typed owner badge goes through the `plugin` namespace, resolved by the `pluginmanager.getPluginTitles` procedure (which needs no access rule: titles are not sensitive).

## When the raw id is the point

A technical-details disclosure, a copyable key or a user-authored id (a step id the user typed) may show the id. Mark it so the lint rule and the leak scanner leave it alone and state why:

```tsx
<IdText value={problem.kindId} kind="key" data-id-display="technical details: the stable kind key" />
```

or with a comment on the line above: `// id-display: author-chosen step id`.

## Testing a renderer

`renderProblemEvidence` from `@checkstack/test-utils-frontend` fails when the rendered text contains a plugin-defined id outside `data-id-display`. Call `assertNoDefinitionIdLeak({ container, label })` for any other component that renders definitions.
