/**
 * The boot shell: ONE loader identity for every pre-app phase.
 *
 * Phase 1 is static HTML in `index.html` (painted before any JS bundle);
 * phase 2 is React's `ShellSkeleton` (shown while providers and the auth
 * plugin mount). Both render THIS markup with THIS stylesheet, so the handoff
 * between them is pixel-identical and invisible:
 *
 * - `vite.config.ts` injects `bootShellCss` + `bootShellMarkup` into
 *   `index.html` at build/dev time (`bootShellHtmlPlugin`), replacing two
 *   placeholder comments;
 * - `ShellSkeleton` renders the same root attributes + the same inner markup,
 *   and relies on the stylesheet the HTML already carries.
 *
 * The layout copies the real shell (Sidebar, TopBar and the page container in
 * `App.tsx`): a docked 224px or railed 88px sidebar with the brand row, a 56px
 * top bar, the page padding and `max-w-7xl`. Like the shell it pads by the
 * `env(safe-area-inset-*)` insets (0 on desktop), so the handoff does not shift
 * on a notched or edge-to-edge phone. The motion is the Checkstack mark
 * drawing its check in a loop, over flat inset placeholder bars with a slow,
 * subtle pulse. Square shapes, no accent colour, no gradients (Porcelain).
 *
 * This module has NO workspace imports: `vite.config.ts` loads it before
 * `@checkstack/*` can resolve, so the palette is passed in by the caller.
 */

/** The boot shell covers the whole screen until the app is ready. */
export const BOOT_SHELL_Z_INDEX = 9999;
/** Check-draw loop length. Both phases share it (CSS and `bootShellPhase`). */
export const BOOT_DRAW_DURATION_MS = 2400;
/** Placeholder-bar pulse length. */
export const BOOT_PULSE_DURATION_MS = 3000;

/**
 * The Checkstack mark geometry. Mirrors `AppMark.logic.ts`
 * (`boot-shell.test.ts` fails when they drift).
 */
export const BOOT_MARK_VIEWBOX = 24;
export const BOOT_MARK_CHECK_POINTS = "6.5,12.5 10.5,16.5 17.5,8";
export const BOOT_MARK_CHECK_STROKE = 3;

export const BOOT_SHELL_LABEL = "Loading Checkstack";
/** Id of the static (phase 1) root; `main.tsx` removes it after first render. */
export const BOOT_SPLASH_ID = "boot-splash";
export const BOOT_STYLE_PLACEHOLDER = "<!-- boot-shell:style -->";
export const BOOT_MARKUP_PLACEHOLDER = "<!-- boot-shell:markup -->";

/** Attributes of the root element, shared by the HTML string and React. */
export const BOOT_SHELL_ROOT_ATTRS = {
  className: "boot-shell",
  role: "status",
  "aria-busy": "true",
  "aria-label": BOOT_SHELL_LABEL,
} as const;

/** The palette subset the boot shell uses (a slice of `porcelainTokens`). */
export interface BootShellPalette {
  ground: string;
  surface: string;
  inset: string;
  ink: string;
  inkContrast: string;
  border: string;
}

export interface BootShellTokens {
  light: BootShellPalette;
  dark: BootShellPalette;
}

function mark({ className }: { className: string }): string {
  return (
    `<svg class="boot-shell__mark ${className}" viewBox="0 0 ${BOOT_MARK_VIEWBOX} ${BOOT_MARK_VIEWBOX}" aria-hidden="true" focusable="false">` +
    `<rect class="boot-shell__mark-box" x="0" y="0" width="${BOOT_MARK_VIEWBOX}" height="${BOOT_MARK_VIEWBOX}"></rect>` +
    `<polyline class="boot-shell__check" points="${BOOT_MARK_CHECK_POINTS}" fill="none" stroke-width="${BOOT_MARK_CHECK_STROKE}" stroke-linecap="square"></polyline>` +
    `</svg>`
  );
}

const bar = ({ className }: { className: string }): string =>
  `<span class="boot-shell__bar ${className}"></span>`;

const NAV_ITEMS = 7;
const FOOT_ITEMS = 2;
const CARDS = 3;

/** The inner markup (everything inside the root element). */
export function bootShellInnerHtml(): string {
  const nav = Array.from({ length: NAV_ITEMS }, () =>
    bar({ className: "boot-shell__item" }),
  ).join("");
  const foot = Array.from({ length: FOOT_ITEMS }, () =>
    bar({ className: "boot-shell__item" }),
  ).join("");
  const cards = Array.from({ length: CARDS }, () =>
    bar({ className: "boot-shell__card" }),
  ).join("");
  return (
    `<div class="boot-shell__sidebar">` +
    `<div class="boot-shell__brand">${mark({ className: "boot-shell__mark--brand" })}<span class="boot-shell__word">Checkstack</span></div>` +
    `<div class="boot-shell__nav">${nav}</div>` +
    `<div class="boot-shell__foot">${foot}</div>` +
    `</div>` +
    `<div class="boot-shell__main">` +
    `<div class="boot-shell__topbar">` +
    bar({ className: "boot-shell__menu" }) +
    mark({ className: "boot-shell__mark--top" }) +
    bar({ className: "boot-shell__search" }) +
    `<div class="boot-shell__actions">${bar({ className: "boot-shell__action" })}${bar({ className: "boot-shell__action" })}</div>` +
    `</div>` +
    `<div class="boot-shell__content"><div class="boot-shell__page">` +
    `<div class="boot-shell__head">${bar({ className: "boot-shell__title" })}${bar({ className: "boot-shell__subtitle" })}</div>` +
    `<div class="boot-shell__cards">${cards}</div>` +
    bar({ className: "boot-shell__chart" }) +
    `</div></div>` +
    `</div>`
  );
}

/** The full static root (phase 1), including the `#boot-splash` id. */
export function bootShellMarkup(): string {
  return `<div id="${BOOT_SPLASH_ID}" class="${BOOT_SHELL_ROOT_ATTRS.className}" role="${BOOT_SHELL_ROOT_ATTRS.role}" aria-busy="${BOOT_SHELL_ROOT_ATTRS["aria-busy"]}" aria-label="${BOOT_SHELL_ROOT_ATTRS["aria-label"]}">${bootShellInnerHtml()}</div>`;
}

function paletteVars({ p }: { p: BootShellPalette }): string {
  return (
    `--boot-ground:${p.ground};--boot-surface:${p.surface};--boot-inset:${p.inset};` +
    `--boot-ink:${p.ink};--boot-ink-contrast:${p.inkContrast};--boot-border:${p.border};`
  );
}

/** The stylesheet. Plain class names + custom properties; no app CSS needed. */
export function bootShellCss({ tokens }: { tokens: BootShellTokens }): string {
  const draw = `${BOOT_DRAW_DURATION_MS}ms`;
  const pulse = `${BOOT_PULSE_DURATION_MS}ms`;
  return `
.boot-shell{${paletteVars({ p: tokens.light })}position:fixed;inset:0;z-index:${BOOT_SHELL_Z_INDEX};display:flex;overflow:hidden;box-sizing:border-box;padding:env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left);background:var(--boot-ground);color:var(--boot-ink);font-family:"Atkinson Hyperlegible Next",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
html.dark .boot-shell{${paletteVars({ p: tokens.dark })}}
.boot-shell *{box-sizing:border-box}
.boot-shell__sidebar{display:none;flex-direction:column;flex-shrink:0;width:224px;padding:14px 10px;background:var(--boot-surface);border-right:1px solid var(--boot-border)}
@media (min-width:768px){.boot-shell__sidebar{display:flex}}
.boot-shell__brand{display:flex;align-items:center;gap:10px;padding:2px 8px 16px;font-size:14px;line-height:20px;font-weight:700;color:var(--boot-ink)}
.boot-shell__mark{display:inline-block;flex-shrink:0;width:20px;height:20px}
.boot-shell__mark--top{width:22px;height:22px}
.boot-shell__mark-box{fill:var(--boot-ink)}
.boot-shell__check{stroke:var(--boot-ink-contrast);animation:boot-shell-draw ${draw} ease infinite;animation-delay:var(--boot-delay-draw,0s)}
.boot-shell__nav{display:flex;flex-direction:column;gap:2px}
.boot-shell__foot{display:flex;flex-direction:column;gap:2px;margin-top:auto}
.boot-shell__item{display:block;height:34px}
.boot-shell__main{display:flex;flex:1 1 0;min-width:0;flex-direction:column}
.boot-shell__topbar{display:flex;flex-shrink:0;align-items:center;gap:12px;height:56px;padding:0 12px;background:var(--boot-surface);border-bottom:1px solid var(--boot-border)}
@media (min-width:768px){.boot-shell__topbar{padding:0 16px}}
.boot-shell__menu{width:36px;height:36px}
.boot-shell__search{flex:1 1 0;max-width:448px;height:32px}
.boot-shell__actions{display:flex;gap:8px;margin-left:auto}
.boot-shell__action{width:32px;height:32px}
.boot-shell__content{flex:1 1 0;min-height:0;overflow:hidden}
.boot-shell__page{display:flex;flex-direction:column;gap:24px;width:100%;max-width:1280px;margin:0 auto;padding:20px 16px}
@media (min-width:768px){.boot-shell__page{padding:24px 36px}}
.boot-shell__head{display:flex;flex-direction:column;gap:8px}
.boot-shell__title{width:192px;max-width:100%;height:28px}
.boot-shell__subtitle{width:288px;max-width:100%;height:16px}
.boot-shell__cards{display:grid;grid-template-columns:1fr;gap:16px}
@media (min-width:640px){.boot-shell__cards{grid-template-columns:repeat(2,1fr)}}
@media (min-width:1024px){.boot-shell__cards{grid-template-columns:repeat(3,1fr)}}
.boot-shell__card{display:block;height:128px;border-radius:6px}
.boot-shell__chart{display:block;height:192px;border-radius:6px}
.boot-shell__bar{display:block;background:var(--boot-inset);border-radius:4px;animation:boot-shell-pulse ${pulse} ease-in-out infinite;animation-delay:var(--boot-delay-pulse,0s)}
html[data-boot-sidebar="rail"] .boot-shell__sidebar{width:88px;align-items:center;padding:14px 6px}
html[data-boot-sidebar="rail"] .boot-shell__brand{justify-content:center;padding:2px 0 16px}
html[data-boot-sidebar="rail"] .boot-shell__brand .boot-shell__mark{width:22px;height:22px}
html[data-boot-sidebar="rail"] .boot-shell__word{display:none}
html[data-boot-sidebar="rail"] .boot-shell__item{width:76px;height:52px}
html[data-boot-sidebar="rail"] .boot-shell__nav,html[data-boot-sidebar="rail"] .boot-shell__foot{align-items:center}
@media (min-width:768px){.boot-shell .boot-shell__menu,.boot-shell .boot-shell__mark--top{display:none}}
.boot-shell[data-bare] .boot-shell__sidebar,.boot-shell[data-bare] .boot-shell__topbar,html[data-boot-bare] .boot-shell__sidebar,html[data-boot-bare] .boot-shell__topbar{display:none}
@keyframes boot-shell-draw{0%{stroke-dasharray:16.7 40;stroke-dashoffset:20}60%,100%{stroke-dasharray:16.7 40;stroke-dashoffset:0}}
@keyframes boot-shell-pulse{0%,100%{opacity:1}50%{opacity:.55}}
@media (prefers-reduced-motion:reduce){.boot-shell *{animation:none}}
.boot-shell[data-motion="off"] *,html[data-boot-motion="off"] .boot-shell *{animation:none}
`.trim();
}

/**
 * Animation phase shared by both loaders. The static splash's CSS clock and
 * React's clock must agree, so React starts each animation part-way through
 * its cycle (a NEGATIVE `animation-delay`) at `(now - anchor) % duration`:
 * `anchor` is the document-timeline time the splash's animations started (read
 * from the live splash; 0, the navigation start, when there is none).
 */
export function bootShellPhase({
  now,
  anchor = 0,
}: {
  now: number;
  anchor?: number;
}): { draw: string; pulse: string } {
  const elapsed = Math.max(0, now - anchor);
  const part = (duration: number): string =>
    `${-Math.round(elapsed % duration)}ms`;
  return {
    draw: part(BOOT_DRAW_DURATION_MS),
    pulse: part(BOOT_PULSE_DURATION_MS),
  };
}

/** Replace the two `index.html` placeholders with the shared style + markup. */
export function injectBootShell({
  html,
  tokens,
}: {
  html: string;
  tokens: BootShellTokens;
}): string {
  if (
    !html.includes(BOOT_STYLE_PLACEHOLDER) ||
    !html.includes(BOOT_MARKUP_PLACEHOLDER)
  ) {
    throw new Error(
      "index.html is missing the boot-shell placeholders " +
        `(${BOOT_STYLE_PLACEHOLDER}, ${BOOT_MARKUP_PLACEHOLDER})`,
    );
  }
  return html
    .replace(
      BOOT_STYLE_PLACEHOLDER,
      () => `<style id="boot-shell-style">${bootShellCss({ tokens })}</style>`,
    )
    .replace(BOOT_MARKUP_PLACEHOLDER, () => bootShellMarkup());
}
