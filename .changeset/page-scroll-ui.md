---
"@checkstack/ui": minor
---

Add the shell-scroll helper (`getShellScrollElement`, `getShellScrollMetrics`, `getShellStickyTopInset`, `scrollShellTo`, `subscribeShellScroll`, `isShellAtBottom`, `useShellScrollContainer` and the `SHELL_*` constants) as the one place that knows which element scrolls the app shell: the document below `lg`, the shell's `<main>` from `lg` up. `EditorPage`'s section index and active-section tracking, the result viewer's sticky verdict header (pins below the sticky top bar), `PageLayout fillHeight` (marks `data-fill-height` so the shell can size it on a phone) and `TableScroller`'s dev check now go through it. `Sheet` and `Dialog` reset `--shell-top-offset` because they are their own scrollport.
