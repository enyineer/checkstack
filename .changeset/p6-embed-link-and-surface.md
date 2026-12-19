---
"@checkstack/embed-common": patch
"@checkstack/embed-backend": minor
---

Embed P6 fixes.

- `isAllowedWidgetOpenUrl` also rejects a backslash protocol-relative path
  (`/\evil.com`), which a browser normalizes to `//evil.com`.
- `resolveWidgetData` passes the widget's `surface` to the entity-link provider,
  so a host can resolve a `home` widget from the viewer's identity.
- The dead `EmbedWidgetDefinition.boundResources` (and `BoundResource`) are
  removed: the per-system authz check is driven by the entity-link provider's
  `boundSystemIds`/`readableSystemIds`, never by a widget-declared binding.
