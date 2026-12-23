import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { cleanup, render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { PerformanceProvider, REDUCE_MOTION_STORAGE_KEY } from "@checkstack/ui";
import { porcelainTokens } from "@checkstack/ui/host";
import {
  BOOT_DRAW_DURATION_MS,
  BOOT_MARK_CHECK_POINTS,
  BOOT_MARK_CHECK_STROKE,
  BOOT_MARKUP_PLACEHOLDER,
  BOOT_PULSE_DURATION_MS,
  BOOT_SHELL_LABEL,
  BOOT_STYLE_PLACEHOLDER,
  bootShellCss,
  bootShellInnerHtml,
  bootShellMarkup,
  bootShellPhase,
  injectBootShell,
} from "./boot-shell";
import { ShellSkeleton, resetBootAnchor } from "../components/AppSkeletons";
import { isPublicPath } from "../public-path";

const root = path.join(import.meta.dir, "..", "..");
const indexHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");
const served = injectBootShell({ html: indexHtml, tokens: porcelainTokens });

/** Tag + class list of every element, depth-first: the structure fingerprint. */
function signature({ el }: { el: Element }): string[] {
  return [
    `${el.tagName.toLowerCase()}.${[...el.classList].join(".")}`,
    ...[...el.children].flatMap((child) => signature({ el: child })),
  ];
}

function parse({ html }: { html: string }): Element {
  const holder = document.createElement("div");
  holder.innerHTML = html;
  return holder.firstElementChild!;
}

beforeEach(() => resetBootAnchor());
afterEach(() => cleanup());

describe("boot shell: static splash and ShellSkeleton are one source", () => {
  it("both phases render the same structure and classes", () => {
    const staticRoot = parse({ html: bootShellMarkup() });
    const reactRoot = parse({ html: renderToStaticMarkup(<ShellSkeleton />) });
    expect(signature({ el: reactRoot })).toEqual(signature({ el: staticRoot }));
    expect(signature({ el: staticRoot }).length).toBeGreaterThan(20);
  });

  it("both phases carry the same a11y root", () => {
    const staticRoot = parse({ html: bootShellMarkup() });
    const reactRoot = parse({ html: renderToStaticMarkup(<ShellSkeleton />) });
    for (const attr of ["role", "aria-busy", "aria-label"]) {
      expect(reactRoot.getAttribute(attr)).toBe(staticRoot.getAttribute(attr));
    }
    expect(staticRoot.getAttribute("aria-label")).toBe(BOOT_SHELL_LABEL);
    expect(staticRoot.getAttribute("role")).toBe("status");
  });

  it("the served index.html carries the shared markup and stylesheet", () => {
    expect(served).toContain(bootShellMarkup());
    expect(served).toContain(bootShellCss({ tokens: porcelainTokens }));
    expect(served).not.toContain(BOOT_STYLE_PLACEHOLDER);
    expect(served).not.toContain(BOOT_MARKUP_PLACEHOLDER);
    // Exactly one labelled loader in the static document.
    expect(served.split(`aria-label="${BOOT_SHELL_LABEL}"`)).toHaveLength(2);
  });

  it("injection fails loudly without the placeholders", () => {
    expect(() =>
      injectBootShell({ html: "<html></html>", tokens: porcelainTokens }),
    ).toThrow();
  });

  it("keeps balanced markup", () => {
    const inner = bootShellInnerHtml();
    expect(inner.split("<div").length).toBe(inner.split("</div>").length);
  });
});

describe("boot shell colours come from porcelainTokens", () => {
  const css = bootShellCss({ tokens: porcelainTokens });
  it("emits every light and dark token the shell uses", () => {
    for (const theme of ["light", "dark"] as const) {
      const p = porcelainTokens[theme];
      for (const value of [p.ground, p.surface, p.inset, p.ink, p.inkContrast, p.border]) {
        expect(css).toContain(value);
      }
    }
  });
  it("hides the mobile-only top bar items on desktop with enough specificity", () => {
    // Regression: an equal-specificity .boot-shell__bar{display:block} declared
    // later re-showed the menu button and mark beside the desktop sidebar.
    expect(css).toContain(
      "@media (min-width:768px){.boot-shell .boot-shell__menu,.boot-shell .boot-shell__mark--top{display:none}}",
    );
  });
  it("scopes dark values to html.dark", () => {
    const dark = css.split("html.dark .boot-shell{")[1]!.split("}")[0]!;
    expect(dark).toContain(`--boot-ground:${porcelainTokens.dark.ground}`);
    expect(dark).not.toContain(porcelainTokens.light.ground);
  });
  it("carries no violet, gradient or spinner", () => {
    expect(served).not.toContain("262 83% 58%");
    expect(served).not.toContain("263 70% 65%");
    expect(css).not.toContain("gradient");
    expect(css).not.toContain("rotate");
    expect(served).not.toContain("boot-splash__spinner");
  });
  it("mirrors the real mark geometry", () => {
    const logic = fs.readFileSync(
      path.join(root, "..", "ui", "src", "components", "AppMark.logic.ts"),
      "utf8",
    );
    expect(logic).toContain(`APP_MARK_CHECK_POINTS = "${BOOT_MARK_CHECK_POINTS}"`);
    expect(logic).toContain(`APP_MARK_CHECK_STROKE = ${BOOT_MARK_CHECK_STROKE}`);
  });
  it("resolves the sidebar mode like App.tsx", () => {
    const app = fs.readFileSync(path.join(root, "src", "App.tsx"), "utf8");
    const key = /SIDEBAR_MODE_KEY = "([^"]+)"/.exec(app)![1]!;
    expect(indexHtml).toContain(`localStorage.getItem("${key}")`);
    expect(indexHtml).toContain("window.innerWidth < 1280");
  });
});

describe("boot shell motion continuity", () => {
  it("starts React's animations part-way through the cycle (negative delay)", () => {
    const now = spyOn(performance, "now").mockReturnValue(5000);
    const { container } = render(<ShellSkeleton />);
    const el = container.firstElementChild as HTMLElement;
    expect(el.style.getPropertyValue("--boot-delay-draw")).toBe(
      `${-(5000 % BOOT_DRAW_DURATION_MS)}ms`,
    );
    expect(el.style.getPropertyValue("--boot-delay-pulse")).toBe(
      `${-(5000 % BOOT_PULSE_DURATION_MS)}ms`,
    );
    now.mockRestore();
  });

  it("continues the live splash's clock when it is present", () => {
    const splash = document.createElement("div");
    splash.id = "boot-splash";
    (splash as unknown as { getAnimations: () => unknown[] }).getAnimations =
      () => [{ currentTime: 700 }];
    document.body.append(splash);
    const now = spyOn(performance, "now").mockReturnValue(5000);
    const { container } = render(<ShellSkeleton />);
    const el = container.firstElementChild as HTMLElement;
    // The splash has run 700ms, so React is 700ms into the cycle too.
    expect(el.style.getPropertyValue("--boot-delay-draw")).toBe("-700ms");
    now.mockRestore();
    splash.remove();
  });

  it("phase is the elapsed time modulo each duration", () => {
    expect(bootShellPhase({ now: 1000 })).toEqual({ draw: "-1000ms", pulse: "-1000ms" });
    expect(bootShellPhase({ now: 7300 })).toEqual({
      draw: `${-(7300 % BOOT_DRAW_DURATION_MS)}ms`,
      pulse: `${-(7300 % BOOT_PULSE_DURATION_MS)}ms`,
    });
  });

  it("static CSS animates by default and reads the delay variables", () => {
    const css = bootShellCss({ tokens: porcelainTokens });
    expect(css).toContain("animation-delay:var(--boot-delay-draw,0s)");
    expect(css).toContain("animation-delay:var(--boot-delay-pulse,0s)");
    expect(css).toContain("@media (prefers-reduced-motion:reduce){.boot-shell *{animation:none}}");
  });

  it("renders no animation in low-power / reduced-motion mode", () => {
    localStorage.setItem(REDUCE_MOTION_STORAGE_KEY, "true");
    const { container } = render(
      <PerformanceProvider>
        <ShellSkeleton />
      </PerformanceProvider>,
    );
    localStorage.removeItem(REDUCE_MOTION_STORAGE_KEY);
    expect(
      (container.firstElementChild as HTMLElement).getAttribute("data-motion"),
    ).toBe("off");
    const css = bootShellCss({ tokens: porcelainTokens });
    expect(css).toContain('.boot-shell[data-motion="off"] *,');
  });

  it("animates when not low power", () => {
    const { container } = render(<ShellSkeleton />);
    expect(
      (container.firstElementChild as HTMLElement).hasAttribute("data-motion"),
    ).toBe(false);
  });
});

describe("boot shell: public pages paint bare", () => {
  const script = (() => {
    const marker = indexHtml.indexOf("window.__CHECKSTACK_BOOTSTRAP__ ||");
    if (marker === -1) throw new Error("public-bare inline script not found in index.html");
    const open = indexHtml.lastIndexOf("<script>", marker) + "<script>".length;
    return indexHtml.slice(open, indexHtml.indexOf("</script>", marker));
  })();

  function runInline({
    pathname,
    config,
  }: {
    pathname: string;
    config?: { publicHost?: string; publicPathPrefixes?: string[] };
  }): boolean {
    const attributes = new Set<string>();
    const fakeWindow = {
      __CHECKSTACK_BOOTSTRAP__: config ? { config } : undefined,
      location: { pathname },
    };
    const fakeDocument = {
      documentElement: { setAttribute: (name: string) => attributes.add(name) },
    };
    new Function("window", "document", script)(fakeWindow, fakeDocument);
    return attributes.has("data-boot-bare");
  }

  const cases: Array<{ pathname: string; prefixes: string[] }> = [
    { pathname: "/status", prefixes: ["/status"] },
    { pathname: "/status/acme", prefixes: ["/status"] },
    { pathname: "/statuspage", prefixes: ["/status"] },
    { pathname: "/", prefixes: ["/status"] },
    { pathname: "/systems", prefixes: [] },
  ];

  it("agrees with isPublicPath for every case", () => {
    for (const { pathname, prefixes } of cases) {
      expect(runInline({ pathname, config: { publicPathPrefixes: prefixes } })).toBe(
        isPublicPath(pathname, prefixes),
      );
    }
  });

  it("marks a custom public host bare on any path", () => {
    expect(runInline({ pathname: "/", config: { publicHost: "status.example.com" } })).toBe(true);
  });

  it("leaves the admin app alone without a bootstrap blob", () => {
    expect(runInline({ pathname: "/status/acme" })).toBe(false);
  });

  it("hides the sidebar and top bar when the page is marked bare", () => {
    expect(bootShellCss({ tokens: porcelainTokens })).toContain(
      "html[data-boot-bare] .boot-shell__sidebar,html[data-boot-bare] .boot-shell__topbar{display:none}",
    );
  });
});

describe("boot shell: the stored Reduce motion choice stops the splash", () => {
  it("reads PerformanceProvider's storage key with its 'true' value", () => {
    expect(indexHtml).toContain(`localStorage.getItem("${REDUCE_MOTION_STORAGE_KEY}") === "true"`);
    expect(indexHtml).toContain('setAttribute("data-boot-motion", "off")');
  });

  it("turns every boot animation off when marked", () => {
    expect(bootShellCss({ tokens: porcelainTokens })).toContain(
      'html[data-boot-motion="off"] .boot-shell *{animation:none}',
    );
  });
});
