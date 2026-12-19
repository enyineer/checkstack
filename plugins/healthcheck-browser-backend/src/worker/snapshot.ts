/* eslint-disable unicorn/consistent-function-scoping -- collectRawElements runs in the page: page.evaluate serialises it, so its helpers must live inside it */
import type { Page } from "playwright-core";
import { withTimeout } from "./timeout";
import { toPlaywrightLocator, type LocatorSpec } from "./locators";

/**
 * The element snapshot behind the editor's "click the screenshot" picker: the
 * visible, meaningful elements of the page with their box, role, accessible
 * name, label, test id and text, each with the best locator that finds it and
 * how many elements that locator matches (1 = unique, so safe to use).
 */

export interface RawElement {
  tag: string;
  role?: string;
  name?: string;
  label?: string;
  testId?: string;
  placeholder?: string;
  text?: string;
  id?: string;
  interactive: boolean;
  box: { x: number; y: number; width: number; height: number };
}

export interface SnapshotElement extends Omit<RawElement, "id" | "interactive"> {
  locator: LocatorSpec;
  matches: number;
}

/** Most elements a snapshot reports (keeps the JSON small enough to store). */
export const MAX_SNAPSHOT_ELEMENTS = 250;

/** Runs in the page: the visible candidate elements, with computed names. */
function collectRawElements(): RawElement[] {
  const clean = (text: string | null | undefined, max: number) => {
    const value = (text ?? "").replaceAll(/\s+/g, " ").trim();
    return value.length > max ? value.slice(0, max) : value;
  };
  const implicitRole = (element: Element): string | undefined => {
    const explicit = element.getAttribute("role");
    if (explicit) return explicit.split(/\s+/)[0];
    const tag = element.tagName.toLowerCase();
    if (tag === "a" && element.hasAttribute("href")) return "link";
    if (tag === "button" || tag === "summary") return "button";
    if (tag === "select") return "combobox";
    if (tag === "textarea") return "textbox";
    if (/^h[1-6]$/.test(tag)) return "heading";
    if (tag === "img" && element.getAttribute("alt")) return "img";
    if (tag === "li") return "listitem";
    if (tag === "input") {
      const type = (element.getAttribute("type") ?? "text").toLowerCase();
      if (["button", "submit", "reset", "image"].includes(type)) return "button";
      if (type === "checkbox") return "checkbox";
      if (type === "radio") return "radio";
      if (type === "range") return "slider";
      if (type === "search") return "searchbox";
      if (type === "hidden") return undefined;
      return "textbox";
    }
    return undefined;
  };
  const labelOf = (element: Element): string | undefined => {
    const id = element.getAttribute("id");
    if (id) {
      const bound = document.querySelector(`label[for="${CSS.escape(id)}"]`);
      if (bound) return clean(bound.textContent, 80);
    }
    const wrapping = element.closest("label");
    return wrapping ? clean(wrapping.textContent, 80) : undefined;
  };
  const nameOf = (element: Element, label: string | undefined): string => {
    const aria = element.getAttribute("aria-label");
    if (aria) return clean(aria, 120);
    const labelledBy = element.getAttribute("aria-labelledby");
    if (labelledBy) {
      const joined = labelledBy
        .split(/\s+/)
        .map((id) => document.querySelector(`#${CSS.escape(id)}`)?.textContent ?? "")
        .join(" ");
      if (clean(joined, 120)) return clean(joined, 120);
    }
    if (label) return label;
    const tag = element.tagName.toLowerCase();
    if (tag === "input") {
      const type = (element.getAttribute("type") ?? "text").toLowerCase();
      if (["button", "submit", "reset"].includes(type)) {
        return clean((element as HTMLInputElement).value, 120);
      }
      return clean(element.getAttribute("placeholder") ?? element.getAttribute("title"), 120);
    }
    if (tag === "img") return clean(element.getAttribute("alt"), 120);
    return clean(element.textContent, 120) || clean(element.getAttribute("title"), 120);
  };

  const selector =
    "a[href],button,summary,input,select,textarea,[role],[data-testid],h1,h2,h3,h4,h5,h6,label,li,img[alt],p,td,th";
  const results: RawElement[] = [];
  const width = window.innerWidth;
  const height = window.innerHeight;
  for (const element of document.querySelectorAll(selector)) {
    const rect = element.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) continue;
    if (rect.bottom < 0 || rect.right < 0 || rect.top > height || rect.left > width) continue;
    const style = getComputedStyle(element);
    if (style.visibility === "hidden" || style.display === "none" || style.opacity === "0") continue;
    const role = implicitRole(element);
    const label = labelOf(element);
    const name = nameOf(element, label);
    const tag = element.tagName.toLowerCase();
    const interactive = [
      "link",
      "button",
      "textbox",
      "checkbox",
      "radio",
      "combobox",
      "searchbox",
      "slider",
      "tab",
      "menuitem",
      "switch",
      "option",
    ].includes(role ?? "");
    const text = clean(element.textContent, 80);
    const testId = (element as HTMLElement).dataset.testid;
    if (!interactive && !testId && text.length === 0 && !name) continue;
    results.push({
      tag,
      ...(role ? { role } : {}),
      ...(name ? { name } : {}),
      ...(label ? { label } : {}),
      ...(testId ? { testId } : {}),
      ...(element.getAttribute("placeholder")
        ? { placeholder: element.getAttribute("placeholder") as string }
        : {}),
      ...(text ? { text } : {}),
      ...(element.getAttribute("id") ? { id: element.getAttribute("id") as string } : {}),
      interactive,
      box: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
    });
  }
  return results;
}

/** The most robust locator that names an element (role+name > label > test id > ...). */
export function bestLocatorFor({ element }: { element: RawElement }): LocatorSpec {
  if (element.role && element.name) {
    return { role: element.role, name: element.name, exact: true };
  }
  if (element.label) return { label: element.label, exact: true };
  if (element.testId) return { testId: element.testId };
  if (element.placeholder) return { placeholder: element.placeholder, exact: true };
  if (element.text && element.text.length >= 2) return { text: element.text, exact: true };
  if (element.id) return { css: `#${element.id.replaceAll(/[^A-Za-z0-9_-]/g, String.raw`\$&`)}` };
  return { css: element.tag };
}

/** Collect the snapshot of the page's current document. */
export async function collectSnapshot({
  page,
}: {
  page: Page;
}): Promise<{ elements: SnapshotElement[]; dropped: number }> {
  const raw = await withTimeout<RawElement[]>({
    run: () => page.evaluate(collectRawElements),
    ms: 4000,
    fallback: [],
  });
  // Interactive elements first (they are what a check clicks), then by position.
  const ordered = raw.toSorted(
    (a, b) =>
      Number(b.interactive) - Number(a.interactive) || a.box.y - b.box.y || a.box.x - b.box.x,
  );
  const seen = new Set<string>();
  const elements: SnapshotElement[] = [];
  let dropped = 0;
  for (const element of ordered) {
    const locator = bestLocatorFor({ element });
    const key = `${JSON.stringify(locator)}@${element.box.x},${element.box.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (elements.length >= MAX_SNAPSHOT_ELEMENTS) {
      dropped += 1;
      continue;
    }
    let matches = 0;
    try {
      matches = await toPlaywrightLocator({ page, spec: locator }).count();
    } catch {
      matches = 0;
    }
    const { id: _id, interactive: _interactive, ...rest } = element;
    elements.push({ ...rest, locator, matches });
  }
  return { elements, dropped };
}
