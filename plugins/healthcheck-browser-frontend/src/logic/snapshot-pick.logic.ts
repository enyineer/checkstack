import {
  locatorKey,
  type Locator,
  type Target,
} from "@checkstack/healthcheck-browser-common";
import type { Box, PageSnapshot, SnapshotElement, SuggestedLocator } from "./browser-run.logic";

/**
 * Pure rules of the element picker: which element a click on the screenshot
 * means, the searchable list that replaces the mouse for keyboard users, and
 * how an element becomes a step target (best locator first, the other ways to
 * find it kept as ordered fallbacks).
 */

export interface Point {
  x: number;
  y: number;
}

function contains({ box, point }: { box: Box; point: Point }): boolean {
  return (
    point.x >= box.x &&
    point.x <= box.x + box.width &&
    point.y >= box.y &&
    point.y <= box.y + box.height
  );
}

/**
 * The element under a point (viewport coordinates). When several nest, the
 * smallest box wins, so a click on a button inside a card picks the button.
 */
export function elementAt({
  elements,
  point,
}: {
  elements: readonly SnapshotElement[];
  point: Point;
}): SnapshotElement | undefined {
  let best: SnapshotElement | undefined;
  let bestArea = Number.POSITIVE_INFINITY;
  for (const element of elements) {
    if (!contains({ box: element.box, point })) continue;
    const area = element.box.width * element.box.height;
    if (area <= bestArea) {
      best = element;
      bestArea = area;
    }
  }
  return best;
}

/** Convert a pointer position on the displayed image to viewport coordinates. */
export function toViewportPoint({
  clientX,
  clientY,
  rect,
  viewport,
}: {
  clientX: number;
  clientY: number;
  rect: { left: number; top: number; width: number; height: number };
  viewport: { width: number; height: number };
}): Point {
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  return {
    x: ((clientX - rect.left) / width) * viewport.width,
    y: ((clientY - rect.top) / height) * viewport.height,
  };
}

function pct(value: number, total: number): string {
  return `${(Math.max(0, value) / Math.max(1, total)) * 100}%`;
}

/** CSS percentages that place a box over the displayed image. */
export function boxStyle({
  box,
  viewport,
}: {
  box: Box;
  viewport: { width: number; height: number };
}): { left: string; top: string; width: string; height: string } {
  return {
    left: pct(box.x, viewport.width),
    top: pct(box.y, viewport.height),
    width: pct(box.width, viewport.width),
    height: pct(box.height, viewport.height),
  };
}

function shorten(value: string | undefined): string | undefined {
  return value && value.length > 60 ? `${value.slice(0, 57)}...` : value;
}

/** A short human name of an element: role and name, or its label, text, test ID. */
export function elementTitle({ element }: { element: SnapshotElement }): string {
  if (element.role && element.name) return `${element.role} '${shorten(element.name)}'`;
  if (element.label) return `${element.tag} labeled '${shorten(element.label)}'`;
  if (element.role) return element.role;
  if (element.text) return `'${shorten(element.text)}'`;
  if (element.placeholder) return `${element.tag} with placeholder '${shorten(element.placeholder)}'`;
  if (element.testId) return `test id '${element.testId}'`;
  return element.tag;
}

/** Elements matching the typed text (title, label, text, test ID), in page order. */
export function filterElements({
  elements,
  query,
}: {
  elements: readonly SnapshotElement[];
  query: string;
}): SnapshotElement[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return [...elements];
  return elements.filter((element) =>
    [elementTitle({ element }), element.label, element.text, element.testId, element.placeholder, element.role, element.name]
      .filter((part): part is string => typeof part === "string")
      .some((part) => part.toLowerCase().includes(needle)),
  );
}

function toLocator({ suggested }: { suggested: SuggestedLocator }): Locator | undefined {
  const locator: Locator = {};
  if (suggested.role) {
    locator.role = suggested.role;
    if (suggested.name) locator.name = suggested.name;
  } else if (suggested.label) locator.label = suggested.label;
  else if (suggested.testId) locator.testId = suggested.testId;
  else if (suggested.placeholder) locator.placeholder = suggested.placeholder;
  else if (suggested.text) locator.text = suggested.text;
  else if (suggested.css) locator.css = suggested.css;
  else return undefined;
  if (suggested.exact === true) locator.exact = true;
  return locator;
}

const LONG_TEXT = 80;

/** Every way the element can be found, most robust first. */
export function candidateLocators({ element }: { element: SnapshotElement }): Locator[] {
  const candidates: Locator[] = [];
  const best = toLocator({ suggested: element.locator });
  if (best) candidates.push(best);
  if (element.role && element.name) candidates.push({ role: element.role, name: element.name });
  if (element.label) candidates.push({ label: element.label });
  if (element.testId) candidates.push({ testId: element.testId });
  if (element.placeholder) candidates.push({ placeholder: element.placeholder });
  if (element.text && element.text.length <= LONG_TEXT) candidates.push({ text: element.text });
  const seen = new Set<string>();
  return candidates.filter((locator) => {
    const key = locatorKey({ locator });
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The step target for a picked element: the best locator first and up to three
 * other ways to find it as the ordered fallback chain.
 */
export function targetFromElement({ element }: { element: SnapshotElement }): Target {
  const [primary, ...rest] = candidateLocators({ element });
  if (!primary) return { css: element.tag };
  const fallbacks = rest.slice(0, 3);
  return fallbacks.length > 0 ? { ...primary, fallbacks } : primary;
}

/** The warning under the picker when the best locator is not unique. */
export function pickWarning({ element }: { element: SnapshotElement }): string | undefined {
  if (element.matches <= 1) return undefined;
  return `${element.matches} elements on the page match this locator. The first one is used unless you narrow it with "Pick the nth match".`;
}

/** Whether a snapshot has elements to pick. */
export function hasElements({ snapshot }: { snapshot: PageSnapshot | undefined }): boolean {
  return snapshot !== undefined && snapshot.elements.length > 0;
}
