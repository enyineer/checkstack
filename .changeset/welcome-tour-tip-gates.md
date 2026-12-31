---
"@checkstack/ai-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/pluginmanager-frontend": patch
"@checkstack/satellite-frontend": patch
---

Tips now declare who they are for: `<Tip>` and `<TipBanner>` take a `gate` (a contract procedure verdict including team access, a surface verdict, or an explicit open reason) and optional `readOnly` wording, so a tip that suggests an action is no longer shown to people who cannot do it.
