---
title: "Adding a tour chapter"
description: "How a plugin contributes a welcome-tour chapter: the chapter model, per-level gates, anchors, done detection, the assistant, and the check:tour guard."
---

The welcome tour is a set of short chapters, each owned by the plugin that owns the feature. A chapter says what a person can do with a feature, points at the real pages and buttons, and is worded for what that person's access allows (view, operate, edit or admin). Checkstack shows each person only the chapters they can use, and asks once, without blocking, when something new becomes usable for them.

This page shows how to add a chapter. The user-facing description is in [The welcome tour](/checkstack/user-guide/concepts/welcome-tour/). Tips, the point-of-use hints, are separate; see [Welcome tour and tips](/checkstack/developer-guide/frontend/tips/).

## Why chapters live in the tips packages

The tour needs a place that every feature plugin may depend on and that depends on none of them. `@checkstack/tips-common`, `@checkstack/tips-backend-api` (the extension point), `@checkstack/tips-backend` and `@checkstack/tips-frontend` already sit at that spot (they own per-user dismissals), so the tour extends them instead of adding a fourth package family. The tips packages never import a feature plugin: chapters arrive through a frontend slot and a backend extension point, so the dependency runs from the feature to the tour (see [Dependency direction](/checkstack/developer-guide/architecture/dependency-direction/)).

## The shape of a chapter

Define chapters in your plugin's `*-common` package, next to its routes and contract, with `defineTourChapter`. The definition is plain data, so the frontend renders it and the assistant reads the same object.

```ts
// core/incident-common/src/tour.ts
import {
  defineTourChapter,
  defineTourContribution,
} from "@checkstack/tips-common";
import { IaNodes, navAnchor, resolveRoute } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { incidentContract } from "./rpc-contract";
import { incidentRoutes } from "./routes";

export const incidentTourContribution = defineTourContribution({
  chapters: [
    defineTourChapter({
      plugin: pluginMetadata,
      id: "respond",
      label: "Incidents",
      promise: "Incidents tell everyone what is broken and what you are doing about it.",
      order: 40,
      since: "1.0.0",
      covers: [incidentRoutes.routes.overview],
      levels: [
        {
          level: "view",
          gate: incidentContract.listIncidents,
          promise: "Follow what is broken right now.",
          steps: [
            {
              id: "list",
              title: "Open Incidents",
              text: "Incidents lists open and past incidents with the systems they affect.",
              anchor: navAnchor(IaNodes.incidents),
              route: incidentRoutes.routes.overview,
            },
            {
              id: "updates",
              title: "Read the updates",
              text: "Open an incident to read its timeline.",
              anchor: navAnchor(IaNodes.incidents),
            },
          ],
        },
        {
          level: "operate",
          gate: incidentContract.createIncident,
          promise: "Declare incidents and keep people informed.",
          steps: [
            {
              id: "declare",
              title: "Declare an incident",
              text: "Incidents are opened by people, not automatically.",
              anchor: navAnchor(IaNodes.incidents),
              route: incidentRoutes.routes.overview,
              action: {
                label: "Open incidents",
                gate: incidentContract.createIncident,
                href: resolveRoute(incidentRoutes.routes.overview),
              },
            },
            {
              id: "resolve",
              title: "Resolve it",
              text: "Resolve the incident when the problem is over.",
              anchor: navAnchor(IaNodes.incidents),
            },
          ],
        },
      ],
    }),
  ],
});
```

Rules `defineTourChapter` enforces (a mistake fails when the module loads, in your plugin's own tests and in CI):

- The id is `<pluginId>.<key>` in lowercase kebab-case.
- Levels are unique and ascend (`view`, `operate`, `edit`, `admin`). Levels are cumulative: a person sees the steps of every level up to the highest they can use. The first level holds the chapter's core steps (2 to 4); each higher level lists only the steps it ADDS (1 to 4), so a higher level never hides what the chapter is for. A step id repeated in a higher level replaces that step's text in place; use it sparingly.
- A chapter has at most 8 steps across all levels, with unique kebab-case step ids.
- Each level's `promise` still covers the chapter's core purpose and names what the level adds (for example "See what needs attention, and say what you are handling"). The panel shows no level label; it shows a "You can view" badge only when a person can just read a chapter that offers more.
- `stepsAtLevel({ chapter, level })` returns the cumulative steps with the level that introduced each one.
- No em dashes in text. Write in plain words, the way a person would say it to a colleague, and use the names the app shows ("Owning team", "Remind me later"). No plugin names, no ids.
- A step has ONE button: its `action` when the person may do it, else a link to its `route`. So give a step a `route` even when it has an `action`.
- `since` is the product version that introduced the chapter; bump `version` when you rewrite one, so people who saw the old text are offered the update.

## Gates are contract procedures

A level's `gate` and a step action's `gate` are contract procedures, never hand-written access rules. The browser asks `accessApi.useUsableAccess(procedure)` and the assistant asks the server, and both run the same plan (`planUsableGate` in `@checkstack/common`). The plan derives the verdict from the procedure's contract metadata and always includes the team path:

| Principal | Verdict |
| --- | --- |
| Holds the global rule | Usable |
| Team grant on any object of the type (viewer, responder, editor, owner), including types that follow a system | Usable at the matching level |
| Team creator grant, or a role on the parent a create is gated by | Usable for the create procedure |
| Neither | Not usable, so the chapter or action is hidden |

Pick the procedure that matches the level: a list or read procedure for `view`, the create procedure for `edit`. A procedure with no access rule (personal features such as notifications) is open to every signed-in user. Never replace a gate with a bare `useAccess(rule)`: a team-scoped manager holds no global rule and would never see the chapter.

## Anchors

`anchor` is an id of a real element that the panel rings ("Show me where"). The sidebar and settings navigation already carry anchors, so most steps need nothing:

| Write | Element |
| --- | --- |
| `navAnchor(IaNodes.systems)` | A level-1 sidebar entry (`home`, `systems`, `problems`, `monitors`, `incidents`, `explore`, `automations`, `settings`) |
| `navAnchor(sloRoutes.routes.overview)` | A listed child page in the sidebar |
| `navAnchor(secretsSettingsPage)` | A page in the Settings navigation (pass the settings descriptor) |

`navAnchor` (from `@checkstack/common`) returns the string the shell stamps on the element (`nav:node:<iaNode>`, `nav:route:<routeId>`, `nav:settings:<pageId>`), so a step cannot point at a name that does not exist. Do not write those strings by hand.

"Show me where" always has an answer. A sidebar entry that has no layout box (the phone's navigation drawer is closed, or its group is folded) is revealed through the shell's `useShellNavigation()` capability from `@checkstack/frontend-api`: `revealNavEntry({ anchor })` opens the drawer on a phone and unfolds the group that holds the entry, the highlight rings it above the drawer, and closing the drawer or pressing the ringed entry ends it. This works on a Settings page too, where the Settings list stands in the place of the main menu: the sidebar shows the main menu while the ring is on it. An anchor that is nowhere reports back to the step, which says "This is on another page." for an element of a page and "Your menu does not have this entry." for a menu entry. Only the main sidebar can be revealed: `check:tour` fails a step anchored on a Settings navigation entry (`nav:settings:*`, `unrevealable-anchor`), because that navigation only exists on the Settings pages. Anchor the Settings entry (`navAnchor(IaNodes.settings)`) or an element on the page instead.

For a button or panel on your own page, spread `tourAnchor` on the element and name the same id in a step:

```tsx
import { tourAnchor } from "@checkstack/tips-frontend";

<Button {...tourAnchor("incident:report")} onClick={handleCreate}>
  Report incident
</Button>
```

A step stays readable when its element is not on the page, so an anchor never blocks a step.

## Register the chapter

Frontend: list `defineTourChapters` (from `@checkstack/tips-common`) in the `extensions` of your plugin. It builds the extension (`<pluginId>.tour`) the tips plugin reads from the `TourChaptersSlot`, so there is no id to write.

```tsx
// core/incident-frontend/src/index.tsx
import { defineTourChapters } from "@checkstack/tips-common";
import { incidentTourContribution } from "@checkstack/incident-common";

const ext = extensionScope({ plugin: pluginMetadata });

export default createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [
    defineTourChapters({ scope: ext, contribution: incidentTourContribution }),
  ],
  // routes...
});
```

Backend: register the same contribution so the assistant can list and explain it (`tour.listMyChapters`).

```ts
// core/incident-backend/src/index.ts
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { incidentTourContribution } from "@checkstack/incident-common";

register(env) {
  env.getExtensionPoint(tourChapterExtensionPoint).register(incidentTourContribution);
  // ...
}
```

After adding `@checkstack/tips-common` and `@checkstack/tips-backend-api` to the package.json files, run `bun run typecheck:references:generate`. If your plugin is part of the platform layer and `tips-backend` already depends on it (as `auth-backend` does), register the chapter from `tips-backend` instead to avoid a package cycle; the auth chapter is registered that way.

## Contributing a step to another chapter

Some chapters belong to nobody. "First steps" is owned by the platform (`tips.first-steps`, defined in `@checkstack/tips-common` with no feature imports), and each plugin adds the step it owns with `defineTourStepContribution`. A step carries its own contract gate, so it appears exactly for the people who can use that plugin's feature, team grants and creator grants included.

```ts
// core/catalog-common/src/tour.ts
import {
  FIRST_STEPS_CHAPTER_ID,
  defineTourContribution,
  defineTourStepContribution,
} from "@checkstack/tips-common";

export const catalogTourContribution = defineTourContribution({
  chapters: [/* the plugin's own chapters */],
  steps: [
    defineTourStepContribution({
      chapter: FIRST_STEPS_CHAPTER_ID,
      order: 10, // lower first
      step: {
        id: "add-system",
        title: "Add a system",
        text: "A system is a thing you want to watch, such as a website or a database.",
        anchor: navAnchor(IaNodes.systems),
        gate: catalogContract.createSystem, // required: this step's own access
        action: {
          label: "New system",
          gate: catalogContract.createSystem,
          href: catalogCreateSystemHref(),
        },
      },
    }),
  ],
});
```

Register the contribution on the frontend and the backend exactly like a chapter (`defineTourChapters` and the call in `init`). Done detection works the same way, keyed `<chapterId>/<stepId>`:

```tsx
extensions: [
  defineTourChapters({
    scope: ext,
    contribution: catalogTourContribution,
    stepDone: { [`${FIRST_STEPS_CHAPTER_ID}/add-system`]: useHasSystem },
  }),
],
```

How the chapter is assembled, in the browser, in the assistant's backend and in `check:tour` alike:

- Steps are ordered by `order`, then by step id, whatever the plugin load order.
- The chapter is usable when at least one contributed step is, and each person sees only the steps whose gate they pass.
- A plugin that is not installed adds no step. When no plugin contributes a step, the chapter does not exist.
- `check:tour` fails when a step names a chapter nobody defines, or when a platform chapter has no steps at all.

Renaming a chapter later is a migration, not a find and replace: stored progress and "don't ask again" dismissals use the id. Add the old id to `TOUR_CHAPTER_ALIASES` in `core/tips-common/src/tour-logic.ts` (old links keep opening the chapter) and a forward migration in the tips backend that renames the rows. The `anomaly.first-steps` to `tips.first-steps` move is the example.

## A broken contribution never breaks the app

The tour is an extra on top of the app, so it fails alone:

- Contributions are validated when they are registered. A malformed chapter, a step with no gate or an older contribution shape is skipped with a console warning that names the extension and chapter.
- `planUsableGate` treats a missing gate as not usable and warns instead of throwing.
- The tour controller, the Home card, the panel and the account menu's Help entry each sit in their own error boundary that logs and renders nothing, so a failure cannot reach the shell's error page.

## Done detection

Progress should be real, not clicks on Next. A step can report whether it is done through a hook keyed `<chapterId>/<stepId>`, passed as `stepDone` to `defineTourChapters`. Keep it on a query the page already makes, return `undefined` while unknown, and omit the hook when there is no honest signal (the person can still mark the chapter done). The "Add a system" step of First steps, contributed by the catalog plugin, is done once the catalog has a system:

```ts
export function useHasSystem(): boolean | undefined {
  const entities = catalogClient.getEntities.useGatedQuery({}, { staleTime: 30_000 });
  // Unknown unless the read is ready: a failed or denied read is not "no system".
  if (entities.state !== "ready") return undefined;
  return entities.data.systems.length > 0;
}
```

## What counts as "new for you"

The tips frontend decides when to prompt; a chapter author does not configure it. Per person it compares the chapters usable now with what the server remembers:

- A chapter usable now that was never offered is new.
- A chapter usable at a higher level than last acknowledged is new because access grew (a team added them, a role changed).
- A chapter whose `version` is higher than the one seen is offered as updated.

The prompt appears at most once per session, batches everything new, and offers Show me, Later (snoozes for three days) and Don't ask again per chapter. The stored fingerprint includes team membership and the types the person's team roles reach, so a team or role change is detected without new events. Everything lives in Postgres, so every pod and device gives the same answer.

## Keep it complete: check:tour

`bun run check:tour` runs next to `check:ia` in CI. It fails when:

- a listed workspace route (under Systems, Monitors, Incidents, Explore or Automations) belongs to no chapter. Add it to a chapter's `covers` or a step `route`, or, for a page a chapter would add nothing to, exempt it in its own plugin's contribution: `defineTourContribution({ exempt: [{ route, reason }] })`. Settings pages are found through the Settings navigation, so they need no chapter (a chapter may still cover one);
- a step anchor names a node, route, settings page or element that does not exist;
- a step is anchored on the route of a page that a level-1 entry opens (`navAnchor(problemsRoutes.routes.overview)`): such a page has no entry of its own, so use the level-1 entry (`navAnchor(IaNodes.problems)`);
- a step's text speaks of the top bar while its anchor is a menu entry (`wrong-anchor`);
- an anchor is declared in source but no step uses it;
- an exemption is stale: the route is gone, is covered by a chapter, or does not need one. `defineTourContribution` rejects an exemption without a real reason when the module loads.

A new feature without a chapter therefore fails CI, so the tour cannot fall behind the app.

## AI parity

A chapter is data the assistant can read: `tour.listMyChapters` returns the chapters the caller can use, in the words for their level, with an `openLink` that opens the panel at that chapter, and `tour.markChapter` / `tour.resetTour` change progress. The guidance section `welcome-tour` tells the assistant to answer "what can I do here?" from the chapters instead of from memory. You get this by registering the backend contribution above; there is nothing more to expose.

## Testing

- Your plugin's chapter is validated when the module loads, so importing it in a test covers the shape.
- Test an action's gate with the gate harness: `harness.holdTeam({ canCreate: true })` proves a team creator sees it, `harness.hold([...])` a global-rule holder, and an empty harness hides it.
- `bun run test scripts/tour-chapters.test.ts` goes through every chapter, step by step, against the real sidebar: each menu entry a step points at must be there, on Home and on a Settings page, with the sidebar open and as a rail. It also refuses words that a new person does not know.
- `bun run test scripts/check-tour.logic.test.ts` covers the guard itself.

## Ordering and construction

A contribution is built with `defineTourContribution` only: the type is branded, so a raw `{ chapters, steps, exempt }` literal does not compile and the shape can grow without breaking contributors. Chapters sort by `order`; to sit next to another plugin's chapter without guessing a number between two orders, pass `after: "<pluginId>.<key>"` or `before: ...` to `defineTourChapter`. An anchor that is not registered (the plugin is absent) is ignored and a cycle of anchors falls back to `order`. The backend registry and the browser use the same `orderChapters` function, so every pod agrees. A plugin's chapters and steps are removed when it is uninstalled.
