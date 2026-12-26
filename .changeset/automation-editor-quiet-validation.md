---
"@checkstack/automation-frontend": patch
"@checkstack/ui": patch
---

The automation editor no longer greets a brand-new draft with red errors. Field, trigger, condition and action errors appear only after the field or card was touched or after a save attempt (which reveals them all and focuses the first). The save-blockers button reads "N things to finish before saving" until then, then becomes a warning. Placeholders are prefixed "e.g." and `Input`/`Textarea` placeholders render in italic so they never look like entered values. `ActionCard` exposes `data-has-errors`.
