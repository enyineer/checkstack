import type { ReactElement } from "react";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";

export interface DisclosureContractOptions {
  /** Name of the disclosure under test (the describe title). */
  name: string;
  /**
   * The element under test. `revision` changes between renders so the
   * contract can prove a user's toggle survives a re-render with NEW data
   * (a refetch, a filter change). Render the disclosure in its usual
   * starting state (open or closed - the contract reads it).
   */
  render: (args: { revision: number }) => ReactElement;
  /**
   * Finds the ONE trigger. Default: the first element carrying
   * `aria-expanded` in the container.
   */
  trigger?: (args: { container: HTMLElement }) => HTMLElement;
}

const findTrigger = ({
  container,
  trigger,
}: {
  container: HTMLElement;
  trigger: DisclosureContractOptions["trigger"];
}): HTMLElement => {
  if (trigger) return trigger({ container });
  const found = container.querySelector<HTMLElement>("[aria-expanded]");
  if (!found)
    throw new Error("disclosureContract: no element with aria-expanded");
  return found;
};

const expandedOf = ({ trigger }: { trigger: HTMLElement }): boolean => {
  const value = trigger.getAttribute("aria-expanded");
  if (value !== "true" && value !== "false") {
    throw new Error(
      `aria-expanded must be "true" or "false", got ${String(value)}`,
    );
  }
  return value === "true";
};

/**
 * The behavioural contract EVERY disclosure (a section that folds, a "more
 * options" toggle, an expandable row) must satisfy. Call it inside a test
 * file; it registers its own tests:
 *
 *  - the trigger reports a real `aria-expanded` and `aria-controls` that
 *    resolves to an element once the panel is open;
 *  - one click is exactly one toggle, and a second click goes back (there is
 *    always a collapse path);
 *  - the trigger stays mounted and keeps focus across toggles;
 *  - the user's choice survives a re-render with new data.
 */
export function disclosureContract({
  name,
  render: element,
  trigger,
}: DisclosureContractOptions): void {
  describe(`disclosure contract: ${name}`, () => {
    afterEach(() => cleanup());

    it("reports a real aria-expanded and a resolvable aria-controls", () => {
      const view = render(element({ revision: 1 }));
      const button = findTrigger({ container: view.container, trigger });
      expandedOf({ trigger: button });
      if (!expandedOf({ trigger: button })) fireEvent.click(button);
      const controls = button.getAttribute("aria-controls");
      expect(controls).not.toBeNull();
      expect(
        // useId ids contain ":", which querySelector rejects.
        // eslint-disable-next-line unicorn/prefer-query-selector
        view.container.ownerDocument.getElementById(controls ?? ""),
      ).not.toBeNull();
    });

    it("one click is one toggle, and a second click goes back", () => {
      const view = render(element({ revision: 1 }));
      const button = findTrigger({ container: view.container, trigger });
      const start = expandedOf({ trigger: button });
      fireEvent.click(button);
      expect(expandedOf({ trigger: button })).toBe(!start);
      fireEvent.click(button);
      expect(expandedOf({ trigger: button })).toBe(start);
    });

    it("keeps the trigger mounted and focused across a toggle", () => {
      const view = render(element({ revision: 1 }));
      const button = findTrigger({ container: view.container, trigger });
      button.focus();
      fireEvent.click(button);
      const after = findTrigger({ container: view.container, trigger });
      expect(after).toBe(button);
      expect(button.isConnected).toBe(true);
      expect(view.container.ownerDocument.activeElement).toBe(button);
    });

    it("survives a re-render with new data in both states", () => {
      const view = render(element({ revision: 1 }));
      const button = findTrigger({ container: view.container, trigger });
      const start = expandedOf({ trigger: button });
      fireEvent.click(button);
      view.rerender(element({ revision: 2 }));
      expect(
        expandedOf({
          trigger: findTrigger({ container: view.container, trigger }),
        }),
      ).toBe(!start);
      fireEvent.click(findTrigger({ container: view.container, trigger }));
      view.rerender(element({ revision: 3 }));
      expect(
        expandedOf({
          trigger: findTrigger({ container: view.container, trigger }),
        }),
      ).toBe(start);
    });
  });
}
