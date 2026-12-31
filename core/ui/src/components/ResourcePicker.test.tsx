import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { useState } from "react";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";

import { ResourcePicker } from "./ResourcePicker";
import { DurationInput } from "./DurationInput";

const ALL = [
  { id: "s1", name: "Checkout" },
  { id: "s2", name: "Search" },
  { id: "s3", name: "Shipping" },
];

function Harness({ initial, multiple }: { initial: string | string[] | null; multiple?: boolean }) {
  const [value, setValue] = useState<string | string[] | null>(initial);
  return (
    <>
      <ResourcePicker
        id="picker"
        noun="system"
        {...(multiple
          ? { mode: "multiple" as const, value: Array.isArray(value) ? value : [], onValueChange: setValue }
          : { value: Array.isArray(value) ? null : value, onValueChange: setValue })}
        search={async ({ query, offset }) => {
          const matches = ALL.filter((item) => item.name.toLowerCase().includes(query.toLowerCase()));
          return { items: matches.slice(offset, offset + 2), hasMore: matches.length > offset + 2 };
        }}
        resolveSelected={async (ids) =>
          ids.map((id) => {
            const found = ALL.find((item) => item.id === id);
            return { id, name: found?.name ?? null, accessible: Boolean(found) };
          })
        }
      />
      <output data-testid="value">{JSON.stringify(value ?? null)}</output>
    </>
  );
}

describe("ResourcePicker", () => {
  afterEach(() => cleanup());

  it("searches on the server, pages and picks", async () => {
    const utils = render(<Harness initial={null} />);
    const input = utils.getByRole("combobox");
    act(() => {
      fireEvent.focus(input);
    });
    await waitFor(() => expect(utils.getByText("Checkout")).toBeTruthy());
    expect(utils.queryByText("Shipping")).toBeNull();
    fireEvent.click(utils.getByText("Show more"));
    await waitFor(() => expect(utils.getByText("Shipping")).toBeTruthy());
    fireEvent.click(utils.getByText("Search"));
    expect(utils.getByTestId("value").textContent).toBe('"s2"');
  });

  it("ignores Enter until the list answers what is typed", async () => {
    const utils = render(<Harness initial={null} />);
    const input = utils.getByRole("combobox");
    act(() => {
      fireEvent.focus(input);
    });
    await waitFor(() => expect(utils.getByText("Checkout")).toBeTruthy());

    // Typing fires in the test DOM after a focus, as in a browser.
    act(() => {
      input.focus();
      fireEvent.focusIn(input);
      fireEvent.change(input, { target: { value: "Ship" } });
      fireEvent.keyUp(input);
    });
    expect((input as HTMLInputElement).value).toBe("Ship");
    // "Checkout" is still listed and highlighted.
    act(() => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(utils.getByTestId("value").textContent).toBe("null");

    await waitFor(() => expect(utils.queryByText("Checkout")).toBeNull());
    act(() => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(utils.getByTestId("value").textContent).toBe('"s3"');
  });

  it("renders the list in a portal so a clipping parent cannot cut it off", async () => {
    // Regression: the quick start's system list was clipped by the dialog's
    // scroll area because it was an absolutely positioned child.
    const utils = render(
      <div data-testid="clip" style={{ overflow: "hidden", height: 40 }}>
        <Harness initial={null} />
      </div>,
    );
    act(() => {
      fireEvent.focus(utils.getByRole("combobox"));
    });
    await waitFor(() => expect(utils.getByText("Checkout")).toBeTruthy());
    const listbox = utils.getByRole("listbox");
    expect(utils.getByTestId("clip").contains(listbox)).toBe(false);
    // Picking from the portaled list still works.
    fireEvent.click(utils.getByText("Checkout"));
    expect(utils.getByTestId("value").textContent).toBe('"s1"');
  });

  it("keeps a selection the person lost access to, labeled", async () => {
    const utils = render(<Harness initial={["s1", "gone"]} multiple />);
    await waitFor(() => expect(utils.getByText(/\(No longer accessible\)$/)).toBeTruthy());
    expect(utils.getByText("gone (No longer accessible)")).toBeTruthy();
    fireEvent.click(utils.getByRole("button", { name: "Remove gone" }));
    expect(utils.getByTestId("value").textContent).toBe('["s1"]');
  });

  it("moves the highlight on a real pointer move, not on a bare mouseenter", async () => {
    // A browser also delivers `mouseenter` for an option that merely comes to
    // sit under a pointer that has not moved (the list opens under the cursor),
    // which used to steal the highlight - and with it Enter's target. See
    // `scripts/no-hover-highlight.test.ts`.
    const utils = render(<Harness initial={null} />);
    const input = utils.getByRole("combobox");
    act(() => {
      fireEvent.focus(input);
    });
    await waitFor(() => expect(utils.getByText("Checkout")).toBeTruthy());

    const options = utils.getAllByRole("option");
    const first = options[0];
    const second = options[1];
    if (!first || !second) throw new Error("expected two options");

    expect(input.getAttribute("aria-activedescendant")).toBe(first.id);

    fireEvent.mouseEnter(second);
    expect(input.getAttribute("aria-activedescendant")).toBe(first.id);

    fireEvent.mouseMove(second);
    expect(input.getAttribute("aria-activedescendant")).toBe(second.id);
  });
});

describe("DurationInput", () => {
  afterEach(() => cleanup());

  function NumberHarness() {
    const [value, setValue] = useState<number | null>(300_000);
    return (
      <>
        <DurationInput id="d" storedAs="ms" presets={["30s", "5min"]} min="10s" value={value} onValueChange={setValue} />
        <output data-testid="value">{String(value)}</output>
      </>
    );
  }

  it("stores numbers in the declared unit and checks bounds", async () => {
    const utils = render(<NumberHarness />);
    expect((utils.container.querySelector("#d") as HTMLInputElement).value).toBe("5");
    expect(utils.getByRole("button", { name: "5 minutes" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(utils.getByRole("button", { name: "30 seconds" }));
    expect(utils.getByTestId("value").textContent).toBe("30000");
    const input = utils.container.querySelector("#d") as HTMLElement;
    act(() => {
      input.focus();
    });
    fireEvent.change(input, { target: { value: "2" } });
    fireEvent.keyUp(input);
    await waitFor(() => expect(utils.getByText(/^Enter (a time from )?10 seconds/)).toBeTruthy());
    expect(utils.getByTestId("value").textContent).toBe("2000");
  });
});
