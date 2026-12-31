---
"@checkstack/frontend": patch
---

One seamless loader on page refresh. The static boot splash and the React `ShellSkeleton` used to be two unrelated loaders (a spinning ring, then a grey pulsing skeleton). Both now render the same markup and stylesheet from `src/boot/boot-shell.ts`: the real shell's frame (sidebar with the Checkstack brand row, top bar, page) with the Checkstack check drawing itself, over flat Porcelain placeholder bars. The handoff is pixel-identical, React continues the splash's animation phase, `prefers-reduced-motion` and the reduce-motion setting render it static, and `PageSkeleton` shares the same subtle pulse. `main.tsx` now flushes the first render synchronously before removing the splash.

Public status pages paint the loader without the admin sidebar and top bar from the very first frame (an inline script reads the server-inlined bootstrap before paint), and the in-app "Reduce motion" choice stops the static splash's animation too, not only the OS setting.
