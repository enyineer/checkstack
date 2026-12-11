---
"@checkstack/ui": major
"@checkstack/ai-frontend": patch
"@checkstack/anomaly-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/eslint-plugin": patch
---

Remove the deprecated `pillToneStyles` table and the `useAnimatedNumber` hook.

BREAKING CHANGES:
- `@checkstack/ui` no longer exports `pillToneStyles` or `useAnimatedNumber`. For status colours, map a `StatusPillTone` to its Porcelain status kind with `pillToneKind` and read `statusKindStyles[kind].text` / `.fill`, or render `StatusPill` / `StatusBadge`. `StatusPillTone` and `pillToneKind` stay. `neutralToneStyle` is also removed (see the sentence-case sweep changeset).

Every core consumer now reads the Porcelain status tokens. Accent stripes that had already been flattened to a neutral rule are dropped where they carried nothing (public status page event cards, the automation run header). The status page's `severityStripeClass` helper is removed.
