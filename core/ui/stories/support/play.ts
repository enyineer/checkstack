import type { StoryObj } from "@storybook/react";
import { screen, userEvent, waitFor, within } from "storybook/test";

type Play = NonNullable<StoryObj["play"]>;

/** Generous: a loaded CI machine draws slowly. */
const PATIENCE = { timeout: 10_000 };

/** What an open menu, picker, dialog or tooltip looks like. */
const OVERLAY =
  "[role=dialog],[role=alertdialog],[role=listbox],[role=menu],[role=tooltip],[data-radix-popper-content-wrapper]";

async function waitForOverlay(): Promise<void> {
  await waitFor(() => {
    if (document.querySelector(OVERLAY) === null) throw new Error("Nothing opened");
  }, PATIENCE);
}

/**
 * `play: pressToOpen({ name: "Add step" })`: presses the control and waits for what it
 * opens, so the story shows the open state and the story runner checks it.
 */
export function pressToOpen({ name, role = "button" }: { name: string | RegExp; role?: string }): Play {
  return async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole(role, { name }, PATIENCE));
    await waitForOverlay();
  };
}

/** Like {@link pressToOpen} for what opens under the pointer or on keyboard focus. */
export function hoverToOpen({ name, role = "button" }: { name: string | RegExp; role?: string }): Play {
  return async ({ canvasElement }) => {
    await userEvent.hover(await within(canvasElement).findByRole(role, { name }, PATIENCE));
    await waitForOverlay();
  };
}

/**
 * `play: press({ name: "Run test", shows: /rejected/ })`: presses the control
 * and waits for its outcome. Several names are pressed one after the other.
 */
export function press({ name, shows }: { name: string | RegExp | (string | RegExp)[]; shows: string | RegExp }): Play {
  return async ({ canvasElement }) => {
    for (const each of Array.isArray(name) ? name : [name]) {
      await userEvent.click(await within(canvasElement).findByRole("button", { name: each }, PATIENCE));
    }
    await screen.findAllByText(shows, undefined, PATIENCE);
  };
}

/** `play: waitForText("Still loading...")`: for what appears by itself after a while. */
export function waitForText(text: string | RegExp): Play {
  return async () => {
    await screen.findAllByText(text, undefined, PATIENCE);
  };
}

/** Like {@link press}, for a button of the dialog that is already open. */
export function pressInDialog({ name, shows }: { name: string | RegExp; shows: string | RegExp }): Play {
  return async () => {
    const dialog = await screen.findByRole("dialog", undefined, PATIENCE);
    await userEvent.click(await within(dialog).findByRole("button", { name }, PATIENCE));
    await screen.findAllByText(shows, undefined, PATIENCE);
  };
}
