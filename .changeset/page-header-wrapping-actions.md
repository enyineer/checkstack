---
"@checkstack/ui": patch
---

`PageHeader` (and so `PageLayout`) no longer squeezes the title when the
actions are wide. The title block keeps at least 16rem; when the actions do not
fit beside it they move to their own line, and a toolbar wider than the page
wraps its buttons instead of overflowing. This fixes the dashboard editor's
header on mid-size screens, where the title broke one word per line and the
description ran under the toolbar.
