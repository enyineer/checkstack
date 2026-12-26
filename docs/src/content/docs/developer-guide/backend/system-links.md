---
title: "Stream to system links"
description: "How log, metric and trace streams link to catalog systems: the shared contract, the readable guard and the places a link shows up."
---

Observability streams and catalog systems are connected through EXPLICIT
links: a stream manager picks the systems a stream belongs to, and the
catalog's system page and the dashboard light up from those links. Links
are never inferred - the UI SUGGESTS candidates from observed
`service.name` values, and a human applies each one.

## The shared contract

All three stream plugins (logstream, metricstream, tracestream) declare the
same four procedures over their own junction table; the input/output
schemas live once in `@checkstack/telemetry-common` (`system-links.ts`) so
the contracts cannot drift:

```ts
listSystemLinks({ streamId })            // -> { systemIds }
setSystemLinks({ streamId, systemIds })  // replace-all, max 200
listStreamsForSystem({ systemId })       // -> { streams: [{ id, name }] }
listLinkedStreamStatuses({ systemIds })  // -> { matches: [...] } (bulk)
```

- `listSystemLinks` / `setSystemLinks` are scoped by the STREAM
  (`instanceAccess: { by: "id", idParam: "streamId" }`, read/manage).
- The write additionally verifies the caller can READ every NEWLY ADDED
  system (the diff against the persisted set), using a USER-scoped catalog
  client (the handler re-enters the router as the caller, one `listSystems`
  membership pass) BEFORE anything persists - a stream manager cannot
  expose a system they cannot see. Retained and removed links need no
  readability, so a manager is never dead-locked by a link a
  broader-privileged user authorized earlier.
- The two reverse lookups are filtered to the caller's readable
  streams in the query (`listFilter`), so the system page and dashboard only ever reveal
  streams the viewer may read.

Storage is a per-plugin junction table with a bare-text `systemId` (no
foreign key into the catalog - the same convention as `incident_systems`
and `system_health_checks`).

## The link editor and suggestions

The editor is `StreamSystemLinksEditor` in `@checkstack/catalog-frontend`: a
controlled system picker plus a "Suggested from observed service names"
affordance. Stream plugins never import it: telemetry owns
`StreamSystemLinksSlot` (`@checkstack/telemetry-common`) and renders it through
`StreamLinkedSystems` (`@checkstack/telemetry-frontend`), and the catalog fills
it. Telemetry keeps the draft, so the links are saved by the one save bar of the
Settings tab together with everything else; the filler only draws the picker and
reports changes. Each plugin supplies its own suggestions:

```tsx
import { ExtensionSlot } from "@checkstack/frontend-api";
import { StreamSystemLinksSlot } from "@checkstack/telemetry-common";

<ExtensionSlot
  slot={StreamSystemLinksSlot}
  context={{
    streamId,
    savedSystemIds, // what is stored, undefined while loading
    systemIds, // what is on screen, not saved yet
    onSystemIdsChange,
    disabled,
    canManage,
    description: "Systems whose pages show this stream.",
    suggestions,
  }}
/>;
```

- tracestream: `listServices({ streamId })` (the service catalog).
- metricstream: label values of `service.name` / `service_name`, sampled
  from the highest-cardinality metric.
- logstream: `listServiceNames({ streamId })` - a bounded scan of the
  newest stored events' `resource` attributes (a suggestion source, not an
  exhaustive catalog).

Suggestions that match a readable catalog system render as chips the
operator explicitly clicks to add; nothing is ever auto-applied.

## Catalog surfaces

- **System page**: each stream plugin fills `SystemTabSectionsSlot`
  with a section of the hub's **Signals** tab (Logs / Metrics / Traces)
  listing the system's linked streams. The section's state hook counts the
  streams, so the Signals tab hides when no plugin has any.
- **Home and system issues**: each plugin contributes a triage issue source
  backed by `listLinkedStreamStatuses` - one query for all systems. The mapping
  is deliberately conservative (e.g. a recent log/trace error spike -> an
  "error" issue; anything ambiguous is skipped) so the "needs attention" view
  stays signal, not noise.

> [!NOTE]
> Health-check ASSIGNMENTS remain the mechanism for "this check probes
> this system". Stream links are about observability data ownership -
> which system's logs/metrics/traces these are - and power navigation,
> and signals, not health state.

## Test it

Every procedure of your stream plugin runs through `callRouter`, with the catalog as a fake. Prove that a system the caller cannot see is refused:

```ts
import { callRouterError, userPrincipal } from "@checkstack/test-utils-backend";

const error = await callRouterError({
  procedure: router.setSystemLinks, // built with a catalog client that lists no systems
  input: { streamId: "stream-1", systemIds: ["hidden-system"] },
  as: userPrincipal({ rules: ["mystream.stream.manage"] }),
});
expect(error).toMatchObject({ code: "FORBIDDEN" });
```

See [Backend utilities](/checkstack/developer-guide/testing/backend-utilities/).
