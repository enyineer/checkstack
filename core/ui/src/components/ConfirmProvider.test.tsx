import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { act, fireEvent, render } from "@testing-library/react";
import { ConfirmProvider, useConfirm, type ConfirmFn } from "./ConfirmProvider";

/** Mount a provider and hand back the live `confirm` function. */
function mountConfirm() {
  let current: ConfirmFn | undefined;
  const Probe = () => {
    current = useConfirm();
    return null;
  };
  const view = render(
    <ConfirmProvider>
      <Probe />
    </ConfirmProvider>,
  );
  return {
    view,
    confirm: () => {
      if (!current) throw new Error("not mounted");
      return current;
    },
  };
}

describe("useConfirm", () => {
  it("resolves true when the user confirms", async () => {
    const { confirm, view } = mountConfirm();
    let result: Promise<boolean> | undefined;
    act(() => {
      result = confirm()({
        title: "Delete check?",
        description: "This cannot be undone.",
        confirmLabel: "Delete",
      });
    });
    expect(view.getByText("Delete check?")).toBeDefined();
    expect(view.getByText("This cannot be undone.")).toBeDefined();
    fireEvent.click(view.getByRole("button", { name: "Delete" }));
    expect(await result).toBe(true);
  });

  it("resolves false when the user cancels", async () => {
    const { confirm, view } = mountConfirm();
    let result: Promise<boolean> | undefined;
    act(() => {
      result = confirm()({ title: "Archive?" });
    });
    fireEvent.click(view.getByRole("button", { name: "Cancel" }));
    expect(await result).toBe(false);
  });

  it("cancels an unanswered request when a newer one arrives", async () => {
    const { confirm, view } = mountConfirm();
    let first: Promise<boolean> | undefined;
    let second: Promise<boolean> | undefined;
    act(() => {
      first = confirm()({ title: "First" });
      second = confirm()({ title: "Second", confirmLabel: "Yes" });
    });
    expect(await first).toBe(false);
    fireEvent.click(view.getByRole("button", { name: "Yes" }));
    expect(await second).toBe(true);
  });

  it("passes a typed-phrase gate through to the dialog", async () => {
    const { confirm, view } = mountConfirm();
    let result: Promise<boolean> | undefined;
    act(() => {
      result = confirm()({
        title: "Uninstall?",
        confirmLabel: "Uninstall",
        confirmPhrase: "uninstall",
      });
    });
    const button = view.getByRole("button", { name: "Uninstall" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(view.getByRole("textbox")).toBeDefined();
    fireEvent.click(view.getByRole("button", { name: "Cancel" }));
    expect(await result).toBe(false);
  });

  it("throws outside a provider", () => {
    const Probe = () => {
      useConfirm();
      return null;
    };
    const original = console.error;
    console.error = () => {};
    try {
      expect(() => render(<Probe />)).toThrow("ConfirmProvider");
    } finally {
      console.error = original;
    }
  });
});
