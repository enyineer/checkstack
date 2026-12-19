---
"@checkstack/backend-api": minor
"@checkstack/notification-smtp-backend": minor
"@checkstack/notification-slack-backend": minor
---

Porcelain email and notification chrome. `wrapInEmailLayout` now renders an ink header with the Checkstack mark (or the admin logo) and an outlined importance label (info neutral grey, warning degraded, critical down), a flat surface card on the warm ground background with a 1px border (no grid pattern, no shadow), cobalt links and one ink call-to-action button (still overridable with `primaryColor` / `accentColor`). Affected subjects show a status glyph shape plus the status word ("Up", "Degraded", "Down", "No data") instead of a coloured dot. New exports: `EMAIL_COLORS`, `EMAIL_IMPORTANCE_BADGES` and `EMAIL_SUBJECT_STATUS`.

The SMTP layout's default button colour is now ink (`#17191C`), and a stored value equal to the old blue default (`#3b82f6`) is treated as not customised, so existing installs move to ink too; a custom brand colour is kept. Slack attachment colours use the Porcelain status hexes: info `#575C64` (neutral grey, was blue), warning `#B56A00`, critical `#C42A1C`.

Upgrade notes (not a breaking change to any package API):
- `wrapInEmailLayout` (`@checkstack/backend-api`) renders a different layout: every email and notification mail changes look (ink header, flat card, ink call-to-action button). Anything that matches on the old HTML or inline colours must be updated.
- `@checkstack/notification-smtp-backend`: the default button colour is now ink (`#17191C`); a stored button colour equal to the old blue default (`#3b82f6`) is treated as not customised and also becomes ink. A custom brand colour is kept.
- `@checkstack/notification-slack-backend`: attachment colours changed to the Porcelain status hexes (info `#575C64`, warning `#B56A00`, critical `#C42A1C`).
