---
"@checkstack/ui": minor
"@checkstack/auth-frontend": patch
"@checkstack/command-frontend": patch
"@checkstack/healthcheck-frontend": patch
---

Modal backdrops are a dark veil in both themes: a new `scrim` token replaces `ink` at 40%, which turned near-white in dark mode. When dialogs or sheets stack, only the bottom one tints the page, so the screen no longer darkens with each layer.

`Input` gains `appearance="bare"` for a borderless field inside its own framed row. The command palette search, the resource and user pickers and the health-check "assign to system" search use it. Zeroing only the ring width by hand left the 2px focus-ring offset painting a frame around the palette's search field.
