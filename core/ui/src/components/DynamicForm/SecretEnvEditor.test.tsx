import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { useState } from "react";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";

import { SecretEnvEditor } from "./SecretEnvEditor";

/**
 * The secret-name combobox's highlight.
 *
 * Same defect class as the `#` mention picker: the option used `onMouseEnter`,
 * which a browser also delivers for an option that merely comes to sit under a
 * pointer that has NOT moved (the list opens under the cursor). That silently
 * moved the highlight, and with it Enter's target. The handler is `onMouseMove`
 * now, which only fires for real pointer movement - see
 * `scripts/no-hover-highlight.test.ts`.
 */

const SECRET_NAMES = ["ALPHA_TOKEN", "BETA_TOKEN"];

function Harness() {
  const [value, setValue] = useState<Record<string, string>>({});
  return (
    <SecretEnvEditor
      id="env"
      value={value}
      onValueChange={setValue}
      secretNames={SECRET_NAMES}
    />
  );
}

/** The option button carrying `name`, which is what receives the handler. */
function optionFor(name: string): HTMLButtonElement {
  const match = [...document.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === name,
  );
  if (!match) throw new Error(`no option for ${name}`);
  return match;
}

const isHighlighted = (name: string): boolean =>
  optionFor(name).classList.contains("bg-accent");

describe("SecretEnvEditor secret-name highlight", () => {
  afterEach(() => cleanup());

  it("highlights on a real pointer move, not on a bare mouseenter", async () => {
    const utils = render(<Harness />);
    fireEvent.click(utils.getByRole("button", { name: /Add secret/ }));

    const secretField = utils.getByPlaceholderText("Secret name");
    act(() => {
      fireEvent.focus(secretField);
    });
    await waitFor(() => {
      expect(utils.getByText("ALPHA_TOKEN")).toBeTruthy();
    });

    // The list landed under a stationary cursor.
    fireEvent.mouseEnter(optionFor("BETA_TOKEN"));
    expect(isHighlighted("BETA_TOKEN")).toBe(false);
    expect(isHighlighted("ALPHA_TOKEN")).toBe(true);

    // A genuine pointer move still moves the highlight.
    fireEvent.mouseMove(optionFor("BETA_TOKEN"));
    expect(isHighlighted("BETA_TOKEN")).toBe(true);
    expect(isHighlighted("ALPHA_TOKEN")).toBe(false);
  });
});
