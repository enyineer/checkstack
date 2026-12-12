---
"@checkstack/ui": minor
"@checkstack/ai-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/queue-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/status-page-frontend": patch
---

Light-mode status contrast: `border-strong` now reaches 3:1 on every surface (light #87887F, dark #6A7077) and status words use the `-text` tokens (`text-status-down-text`). A new `themes.contrast.test.ts` parses `themes.css` and fails when a status text token is below 4.5:1 or `border-strong` below 3:1 on any surface.

Upgrade notes (not a breaking change to any package API):
- `border-strong` is darker in both themes (secondary borders), which breaks pixel-exact visual comparisons.
