import { expect } from "bun:test";

/**
 * Plain-DOM assertions for the component tests. The jest-dom matchers are
 * registered at runtime by the test setup but have no type declarations in this
 * package, so the tests assert through these helpers instead.
 */
type Control = HTMLElement & { disabled?: boolean; checked?: boolean };

export function expectPresent(element: HTMLElement | null): void {
  expect(element).not.toBeNull();
}

export function expectDisabled(element: HTMLElement): void {
  expect((element as Control).disabled).toBe(true);
}

export function expectEnabled(element: HTMLElement): void {
  expect((element as Control).disabled).toBe(false);
}

export function expectChecked(element: HTMLElement): void {
  expect((element as Control).checked).toBe(true);
}

export function expectUnchecked(element: HTMLElement): void {
  expect((element as Control).checked).toBe(false);
}

export function expectAttribute(
  element: HTMLElement,
  name: string,
  value: string,
): void {
  expect(element.getAttribute(name)).toBe(value);
}

export function expectText(element: HTMLElement, text: string): void {
  expect(element.textContent ?? "").toContain(text);
}

export function expectEmpty(element: HTMLElement): void {
  expect(element.innerHTML).toBe("");
}
