---
"@checkstack/automation-common": minor
"@checkstack/automation-frontend": minor
"@checkstack/automation-backend": minor
"@checkstack/ai-common": minor
"@checkstack/ai-frontend": minor
"@checkstack/ai-backend": minor
---

Automations page tabs and the page-aware Assistant panel.

**Automations.** The Automations page now has four tabs, each at its own URL: Automations (`/automations`), Runs (`/automations/runs`, new: every automation's runs with an automation column and a status filter), Templates (`/automations/templates`, the template gallery) and Playground (`/automations/playground`). The palette gains an "Automation runs" command.

**Assistant.** The Assistant right-hand panel (top bar, `Ctrl+J` / `Cmd+J`) is now a full conversation instead of a placeholder. Each user turn sends a `pageContext` (path, route id, breadcrumb trail, route params, declared subjects) so "is anything wrong here?" needs no ids; a chip names the page and lets the user stop sending it. "Open full view" continues the conversation at `/assistant?conversation=<id>`. The chat UI moved into a shared `AssistantConversation` component used by both views, restyled to Porcelain (no gradients or shadows). The backend adds the page to the system prompt as an untrusted-data block after the stable prefix; it grants nothing, since every tool call is still authorized as the user.

- ai-common: new `ChatPageContextSchema`, `clampPageContext` and `PAGE_CONTEXT_LIMITS`.
- ai-backend: `/api/ai/chat` accepts an optional `pageContext` on a user turn; new `buildPageContextPreamble`.

Upgrade notes (not a breaking change to any package API):
- `automationRoutes.routes.create` moved from `/automations/new` to `/automations/templates` (the old URL redirects). `automationRoutes.routes.playground` is now a child page of the Automations page instead of a sidebar entry, and a new `automationRoutes.routes.allRuns` route exists.
- The `/assistant` full view is no longer a sidebar entry (`ia.listed: false`); reach it from the panel or the palette. Its page title is now "Assistant".
- automation-frontend no longer exports page modules `AutomationListPage`, `AutomationTemplatePickerPage` or `TemplatePlaygroundPage` (they were internal lazy-loaded pages).

State and scale: no new state. The page context is per turn and never stored; the panel's open conversation id lives in the browser tab's sessionStorage; conversations stay in shared Postgres as before.
