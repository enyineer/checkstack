/* eslint-disable unicorn/consistent-function-scoping, unicorn/prefer-dom-node-text-content --
   the function is serialized into the page, so its helpers live inside it; and only innerText
   leaves out what is hidden. */
import type { StoryFacts } from "./story-state.logic.ts";

/**
 * Measures the open story for `story-state.logic.ts`. Serialized into the page
 * by `page.evaluate`, so it uses nothing from this module.
 */
export function measureStory(): StoryFacts {
  const content = document.querySelector<HTMLElement>("[data-story-content]");
  // Overlays (menus, dialogs, toasts) are drawn next to the story root.
  const overlays = [...document.body.children].filter(
    (element) =>
      !["SCRIPT", "STYLE", "LINK"].includes(element.tagName) &&
      !element.id.startsWith("storybook-") &&
      !/\bsb-/.test(element.className.toString()),
  );
  const roots = [content, ...overlays].filter((root): root is HTMLElement => root instanceof HTMLElement);

  const isVisible = (element: Element) => {
    const box = element.getBoundingClientRect();
    return (
      box.width > 1 &&
      box.height > 1 &&
      element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    );
  };
  const isShown = (selector: string) =>
    roots.some((root) => [root, ...root.querySelectorAll(selector)].some(
        (element) =>
          element.matches(selector) &&
          // A checkbox is a hidden input with its picture beside it.
          (isVisible(element) || (element.matches("input") && element.parentElement && isVisible(element.parentElement))),
      ),
    );

  const text = roots
    .flatMap((root) => [
      root.innerText,
      ...[...root.querySelectorAll("[aria-label],[alt],[placeholder],input,textarea")]
        .filter((element) => isVisible(element))
        .map(
          (element) =>
            element.getAttribute("aria-label") ??
            element.getAttribute("alt") ??
            element.getAttribute("placeholder") ??
            (element as HTMLInputElement).value,
        ),
    ])
    .join(" ")
    .replaceAll(/\s+/g, " ")
    .trim();

  /** Light or dark, by the background the element really paints. */
  const surfaceTheme = (element: Element): "light" | "dark" => {
    const [r = 255, g = 255, b = 255] = (getComputedStyle(element).backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128 ? "dark" : "light";
  };
  const panes = [...(content?.querySelectorAll("[data-theme]") ?? [])];

  const evidence = {
    open: [
      "[role=dialog]",
      "[role=alertdialog]",
      "[role=listbox]",
      "[role=menu]",
      "[role=tooltip]",
      "details[open]",
      "[data-state=open]",
      "[aria-expanded=true]",
    ],
    error: [
      "[role=alert]",
      "[aria-invalid=true]",
      "[class*=text-destructive]",
      "[class*=text-status-down]",
      "[class*=bg-status-down]",
    ],
    loading: ["[aria-busy=true]", "[role=status]", "[role=progressbar]", ".bg-skeleton", "svg[class*=lucide-loader]"],
    disabled: [":disabled", "[aria-disabled=true]", "[data-disabled]"],
    success: ["[class*=text-status-up]", "[class*=bg-status-up]", "[class*=text-success]", "[class*=text-status-ok]"],
  } as const;

  return {
    textLength: text.length,
    blank:
      text.length === 0 &&
      ![...(content?.querySelectorAll("*") ?? [])].some((element) => isVisible(element)) &&
      overlays.every((overlay) => !isVisible(overlay)),
    saysNothing: document.querySelector("[data-renders-nothing]") !== null,
    codeTheme: content?.dataset.resolvedTheme ?? "unknown",
    surfaces: (panes.length > 0 ? panes : [document.body]).map((element) => surfaceTheme(element)),
    rawStatusWords: roots
      .flatMap((root) => [...root.querySelectorAll("[data-status]")])
      // The glyph beside the word is an SVG and carries the status, too.
      .filter((element) => element instanceof HTMLElement)
      .map((element) => element.innerText.trim())
      .filter((word) => /^[a-z][a-z_-]*$/.test(word)),
    shown: (Object.keys(evidence) as (keyof typeof evidence)[]).filter((state) =>
      isShown(evidence[state].join(",")),
    ),
  };
}
