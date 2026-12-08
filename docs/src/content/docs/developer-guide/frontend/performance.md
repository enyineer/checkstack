---
title: "Performance degradation"
description: "Gate animation and backdrop-blur classes behind usePerformance().isLowPower, enforced by the checkstack/no-unguarded-animation ESLint rule."
---

Checkstack targets a wide range of devices and users who ask for less motion,
so expensive visual effects must degrade gracefully. The
`.claude/rules/performance.md` rule mandates that animations, backdrop blurs,
and heavy transitions be disabled when `usePerformance().isLowPower` is true.
The `checkstack/no-unguarded-animation` ESLint rule is the forcing function
that catches new effects that forget this.

## When isLowPower is true

`isLowPower` is true when either of these holds:

- The user turned on **Reduce motion** (Settings > Appearance, or the top bar
  toggle for anonymous visitors). For signed-in users the preference is stored on the
  server through `theme.setUiPreferences` and follows them across devices; see
  [Theming](/checkstack/developer-guide/frontend/theming/).
- The operating system reports `prefers-reduced-motion: reduce`.

There is no automatic hardware detection. Earlier versions measured the frame
rate on first load and silently switched to "low power"; that probe is gone.
The flag keeps its `isLowPower` name so existing consumers need no change.

```tsx
const { isLowPower, reduceMotion, prefersReducedMotion } = usePerformance();
// isLowPower === reduceMotion || prefersReducedMotion
```

> [!NOTE]
> `manualLowPower`, `toggleManualLowPower` and `setManualLowPower` remain as
> deprecated aliases of `reduceMotion` / `setReduceMotion`. They only change the
> local value; to save the preference for a signed-in user, use
> `useUiPreferences()` from `@checkstack/theme-frontend`.

## What is left to degrade after Porcelain

The Porcelain redesign removed the heaviest effects outright rather than
gating them: the aurora background layer, glass `backdrop-blur` panels, glow
shadows, gradient fills and the radial gauge are gone, and overlay scrims are
a plain `bg-ink/40` with no blur. The status primitives (`StatusGlyph`,
`StatusBadge`, `HeartbeatStrip`, `SloScale`, `CountPill`,
`FreshnessIndicator`) are static by design: no pulse, no spin, no
interpolation, so they need no fallback.

What still moves, and therefore still needs the guard below:

- spinners and skeleton shimmer;
- dialog, sheet, popover and toast enter/exit transitions;
- tab panel fades and the tab activation flash;
- chart line/area animation and value counters (`AnimatedCounter`);
- the notification bell ring.

Do not reintroduce blur, glow or animated backgrounds: they are against the
Porcelain visual rules (see
[Theming system](/checkstack/developer-guide/frontend/theming/)), not just a
performance concern.

## The canonical guard idiom

Read the device tier from the `usePerformance` hook and gate the effect class
behind `isLowPower`. Use the `cn(...)` helper so the class is dropped entirely
when the device is low-power:

```tsx
import { usePerformance } from "@checkstack/ui";

function LoadingSpinner({ size }: { size: Size }) {
  const { isLowPower } = usePerformance();
  return (
    <svg
      className={cn(
        "text-muted-foreground",
        !isLowPower && "animate-spin",
        sizeClasses[size],
      )}
    />
  );
}
```

A conditional expression works too, and a JS-level guard is fine for
value-based animations (e.g. an animated counter that jumps straight to its
target when `isLowPower` is true):

```tsx
className={isLowPower ? "" : "animate-pulse"}
```

```tsx
if (value === 0 || duration === 0 || isLowPower) {
  setDisplayValue(value);
  return;
}
```

## What the lint rule checks

`checkstack/no-unguarded-animation` runs at `warn` severity over frontend
source only (`core/*-frontend/src`, `plugins/*-frontend/src`, `core/ui/src`).
Storybook stories and test files are excluded. It scans `className` / `class`
attributes and the string arguments of `cn()` / `clsx()` / `cva()`, matching
the `animate-*`, `backdrop-blur*`, `fade-in*`, `fade-out*`, `zoom-in*`,
`zoom-out*`, `slide-in-*`, and `slide-out-*` Tailwind families.

A static lint cannot prove a runtime guard, so the rule biases toward few
false positives:

- A matched class that is the right operand of a logical or conditional
  expression referencing `isLowPower` (the idiom above) is treated as guarded
  and never warned.
- For class strings composed across multiple statements, the rule only warns
  when the enclosing module never references `isLowPower` at all. If the guard
  appears anywhere in the file, the rule assumes the author handled it and
  stays silent.

> [!NOTE]
> The rule is `warn`-only and MUST NOT be escalated to `error` (nor forced
> green via `--max-warnings 0`). It informs authors; it does not block CI.
> See `.agent/rules/code-style-guide.md`.

### Options

Two options mirror the allow-list shape of the other custom rules:

```js
"checkstack/no-unguarded-animation": [
  "warn",
  {
    // Cheap/always-on tokens that never need a guard (exact class match).
    allowedClasses: ["fade-in-0"],
    // Extra guard identifier names beyond the built-in `isLowPower`.
    additionalGuardIdentifiers: ["reduceMotion"],
  },
],
```

## Known gap: CSS @keyframes

The rule cannot see raw CSS `@keyframes` / `animation:` declarations in `.css`
files (e.g. `core/ui/src/themes.css`), because ESLint does not parse CSS and
the guard there is runtime class-swapping rather than a static expression.
Covering that would need a separate stylelint pass or a class-name allow-list
convention. Until then, guard CSS-driven animations by toggling the class that
applies them behind `isLowPower`.

## Related guard

The `checkstack/porcelain-visual-rules` rule also flags infinite animations
(`animate-pulse`, `animate-spin`, `animate-ping`, `animate-bounce`) that are not
behind the guard in the same expression, together with blurs, glows and the
other banned Porcelain effects. See
[UI guards](/checkstack/developer-guide/frontend/ui-guards/).
