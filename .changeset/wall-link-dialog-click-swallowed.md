---
"@checkstack/ui": patch
"@checkstack/triage-frontend": patch
---

Fix the "Create a wall link" dialog swallowing the Home/Dashboard switch. The name field's validation message appeared on blur and a centred dialog re-centred as its pickers loaded, so the segment moved between mouse-down and mouse-up and the click was lost. The error line now reserves its space and the dialog is top-anchored (new `DialogContent` `anchor="top"` option for dialogs whose content grows after opening).
