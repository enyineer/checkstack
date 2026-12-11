---
title: "Integration Events"
description: "How a domain plugin makes its events deliverable to external systems: register an automation trigger, and users pair it with an integration action."
---

You make a platform event deliverable to external systems (webhooks, Jira, Teams, Webex) by registering it as an **automation trigger**. There is no separate integration event registry: a user builds an automation whose trigger is your event and whose action is a provider's action (for example "Send webhook"), and the automation engine handles dispatch, retries and run history.

## Expose an event

1. Define the hook in your plugin (`defineHook` with a zod payload schema). The hook id is a persisted wire id: never rename it.
2. Emit it where the event happens (`emitHook`).
3. Register a trigger for it with `defineTrigger` and `automationTriggerExtensionPoint`, declaring the payload schema and a `contextKey`.

```typescript
import { z } from "zod";
import { defineHook } from "@checkstack/common";
import {
  automationTriggerExtensionPoint,
  defineTrigger,
} from "@checkstack/automation-backend";

export const incidentHooks = {
  incidentCreated: defineHook({
    id: "incident.created",
    payload: z.object({
      incidentId: z.string(),
      systemIds: z.array(z.string()),
      title: z.string(),
    }),
  }),
};

env.getExtensionPoint(automationTriggerExtensionPoint).register(
  defineTrigger({
    id: "created",
    label: "Incident created",
    description: "Fires when a new incident is created",
    category: "Incidents",
    icon: "AlertTriangle",
    hook: incidentHooks.incidentCreated,
    payloadSchema: incidentHooks.incidentCreated.payload,
    contextKey: (payload) => payload.incidentId,
  }),
);
```

The full trigger reference (config, filters, `projectPayload`, setup-backed triggers) is in [Extending the automation platform](/checkstack/developer-guide/backend/automations/extending/#registering-a-trigger).

## Delivery

Delivery runs as an automation action of a provider plugin. See the [Integration System](/checkstack/developer-guide/backend/integrations/system/) for providers and connections, and the [Provider implementation guide](/checkstack/developer-guide/backend/integrations/providers/) to add one.
