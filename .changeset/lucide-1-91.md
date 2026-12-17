---
"@checkstack/common": major
"@checkstack/ui": minor
"@checkstack/scripts": patch
---

Upgrade lucide-react to 1.91.0 (pinned exactly in `@checkstack/common`).

BREAKING CHANGES:

- The `LucideIconName` / `IconName` types follow lucide 1.91. 57 icons were renamed, for example `Trash2` is now `Trash`, `CircleAlert` is now `CircleExclamationPoint`, `TriangleAlert` is now `TriangleExclamationPoint`, `ShieldAlert` is now `ShieldExclamationPoint` and `Link2` is now `LinkHorizontal`. Plugins that name an icon in a route, setting, problem kind or alert type must use the new name.
- Stored and authored names keep working: `DynamicIcon` maps an old name to its current one through the new `legacyLucideIconNames` / `resolveIconName` exports, so saved alert types, GitOps files and older plugins still show their icon.
- New plugin scaffolds depend on lucide-react `^1.91.0`.
