---
"@checkstack/embed-frontend": minor
"@checkstack/backstage-frontend": minor
"@checkstack/common": minor
"@checkstack/ai-backend": patch
---

The embed and Backstage settings pages (phase P1a).

- `@checkstack/embed-frontend`: the Embeds settings page (Settings > Organization), which toggles each host surface and its widgets.
- `@checkstack/backstage-frontend`: the Backstage links review (Settings > Organization), where a system manager sees the annotation claims, the suggestions and the ignored list, and can reject, restore or accept a link.
- `@checkstack/common`: `/settings` reserves the `embed` and `backstage` mount nouns for the two new pages.
- `@checkstack/ai-backend`: the bundled docs index follows the Backstage interface page.
