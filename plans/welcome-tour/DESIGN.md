# Welcome tour: design proposal

Status: proposal, not built. Decisions needed at the end.

## What exists today

- **Tips** (`core/tips-*`): lightbulb popovers (`<Tip>`) and banners (`<TipBanner>`)
  on 8 pages (health checks, catalog, incidents, announcements, GitOps, home).
  Dismissal is stored per user (`user_tip_dismissal`) and can be reset from the
  help menu ("Show tips again").
- **Getting started checklist** (`dashboard-frontend`): three steps for a fresh
  install (add a system, attach a health check, connect a channel). Only shown
  while there are zero systems.

What tips do well: a hint at the exact moment you use a feature. What they do
not do: tell you what Checkstack can do for YOU, where things live, or that
something new became available. A tip on a page you never open is never seen.
They also ignore permissions: a viewer sees the same banner as an admin.

Keep tips for point-of-use hints. Add a tour for orientation. Fold the
checklist into the tour.

## The idea in one paragraph

Each plugin contributes short **tour chapters** ("Respond to incidents",
"Build automations", "Write GitOps files") as data. Checkstack shows a user only
the chapters they can act on, worded for what they can actually do (view vs
operate vs edit vs admin). A chapter is 2 to 4 steps; each step points at the
real UI (the sidebar entry, a button) and can open the page. Checkstack remembers
per user which chapters, at which version, they have seen, and which capabilities
they had. When a new chapter becomes relevant (a new feature ships, or they gain
a permission), it asks once, non-blocking: "You can now manage incidents. Take a
1-minute look?"

## User experience

### First sign-in

A welcome card on Home (not a modal): "Welcome to Checkstack. Here is what you
can do" with 3 to 6 chapter cards picked for this user, each with a one-line
promise and "Show me". Plus "Take the full tour" and "Not now". The card never
blocks the page; "Not now" moves it to the help menu.

### A chapter

A side panel (the same sheet pattern as the assistant), not a dark overlay:

1. Text in user words ("Incidents tell everyone what is broken and what you are
   doing about it").
2. "Where": the sidebar entry is highlighted (a ring on the real element, found
   by a stable `data-tour` anchor). "Open it" navigates there.
3. One action the user can try right now, gated by the same contract-derived
   verdict as the button (`useProcedureAccess`), e.g. "Create a test incident"
   or for a viewer "Subscribe to updates".
4. Done detection where cheap (like the checklist: "You created your first
   health check") so progress is real, not clicks on Next.

Side panel instead of a spotlight overlay because overlays break when the page
layout changes, cover the thing they explain, fail on small screens and are the
first thing users skip. The panel stays open while the user clicks around.

### Later: "Something new for you"

A small, dismissable prompt (bell-style, top bar or Home), at most once per
session, batching everything new:

- "You were added to Payments with the Responder role. You can now acknowledge
  issues and update incidents. Show me / Later / Don't ask again"
- "New in Checkstack: Quiet hours and digests. Show me / Later"

"Later" snoozes for a few days; "Don't ask again" for that chapter only. The
help menu always has "Tour: what you can do" with every chapter, new ones
marked.

### The assistant

The assistant can run a chapter ("show me how incidents work" opens the panel
at that chapter) and answer "what can I do here?" from the same data.

## Model

```ts
// tour-common (platform package; plugins contribute, never the reverse)
interface TourChapter {
  id: string;                    // "incident.respond"
  pluginId: string;
  title: string;                 // "Respond to incidents"
  promise: string;               // one line for the card
  audience: TourAudience[];      // which capability levels it is for
  // Gate derived from the contract, never hand-written access rules:
  gate: { procedure: ContractProcedure } | { capability: CapabilityId };
  version: number;               // bump to re-offer a rewritten chapter
  since: string;                 // plugin version that introduced it ("What's new")
  steps: TourStep[];             // 2-4
  done?: { query: ...; isDone: (data) => boolean }; // optional real progress
}

interface TourStep {
  text: string;
  anchor?: string;               // data-tour id on a real element
  route?: RouteRef;              // resolveRoute, never a hard-coded path
  action?: { label: string; procedure: ContractProcedure };
}
```

Variants per audience let one chapter read differently for a viewer ("follow
incidents") and an editor ("declare and run incidents") without two chapters.

## Personalisation and "ask when something changes"

Per user, durable, server-side (Postgres, extending the tips backend):

- `tour_progress(user_id, chapter_id, version, state: offered|seen|done|declined, at)`
- `tour_fingerprint(user_id, capabilities_hash, plugin_set_hash, at)`

On load the frontend computes the chapters this user can use now (same gates
as the UI) and compares with progress:

- available, never seen, and the user existed before the chapter's `since` or
  gained the gating capability after their last fingerprint -> "new for you"
- `version` higher than the seen version -> offered again as "updated"
- gate no longer passes -> hidden, progress kept

Capability changes come from the access model already in place (roles, team
roles, inheritance), so "you were added to a team" or "your role changed" is
detected without new events. Everything lives in the shared database, so every
pod and device agrees (state-and-scale rule).

## Keeping it complete as features arrive

- A CI check (`check:tour`, next to `check:ia`): every listed IA route belongs to
  a chapter or carries an explicit `tour: { exempt: reason }`. A new feature
  without a chapter fails CI, so the tour cannot silently fall behind.
- Each chapter's anchors are checked in tests (the `data-tour` id exists in the
  component it names), so a redesign that removes an anchor breaks a test, not
  the tour.
- Text lives with the plugin that owns the feature, like the AI guidance.

## AI parity

- `tour.listMyChapters` (read): chapters available to the caller, with progress.
- `tour.markChapter` (mutate, own progress only).
- Guidance: "When a user asks what they can do or where something is, use the
  tour chapters".

## Accessibility and performance

Panel is keyboard operable, Esc closes, focus returns. The highlight ring is
static under `isLowPower` and `prefers-reduced-motion`. No polling: progress is
fetched once and updated on change.

## Rollout

1. `tour-common` / `tour-backend` (extend tips storage) / `tour-frontend`
   (panel, Home card, "new for you" prompt, help menu).
2. Chapters for the core areas (about 12): Home and triage, Systems, Health
   checks, Incidents, Maintenance, SLOs, Dashboards, Signals, Automations,
   Notifications, Teams and access, Settings and GitOps.
3. Migrate the getting-started checklist into a "First steps" chapter for
   admins; keep tips as they are.
4. `check:tour` in CI, docs, stories, tests.

## Decisions needed

1. Panel (recommended) or spotlight overlay for the steps?
2. First sign-in: show the welcome card on Home (recommended), or start the
   tour automatically?
3. "New in Checkstack" for everyone (feature announcements), or only when a
   new feature is also newly usable by that user (recommended: only usable
   ones, to stay quiet)?
