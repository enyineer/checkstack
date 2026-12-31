---
"@checkstack/frontend-api": minor
"@checkstack/frontend": patch
"@checkstack/triage-frontend": patch
---

Home's page title comes first for every visitor. A guest saw the "Sign in to see your systems" card above the "Home" title, and a signed-in user saw the welcome tour card above "Needs attention". A Home section that renders the page title now declares `pageTitle: true` in its `HomeSectionSlot` metadata and renders the `HomeTopSlot` cards under its header; with no such section the shell renders a "Home" title with the cards under it.
