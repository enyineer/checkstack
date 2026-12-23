import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { ConfirmProvider, useConfirm, type ConfirmHelpers } from "./ConfirmProvider";

afterEach(cleanup);

/** Mount a provider and hand back the live `confirm` function. */
function mountConfirm() {
  let current: ConfirmHelpers | undefined;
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
  const revoke = (name: string) =>
    ({ action: "revoke", name, effect: "It stops working." }) as const;

  it("resolves true when the user confirms", async () => {
    const { confirm, view } = mountConfirm();
    let result: Promise<boolean> | undefined;
    act(() => {
      result = confirm().confirmAction(revoke("CI"));
    });
    fireEvent.click(view.getByRole("button", { name: "Revoke" }));
    expect(await result).toBe(true);
  });

  it("resolves false when the user cancels", async () => {
    const { confirm, view } = mountConfirm();
    let result: Promise<boolean> | undefined;
    act(() => {
      result = confirm().confirmAction(revoke("CI"));
    });
    fireEvent.click(view.getByRole("button", { name: "Cancel" }));
    expect(await result).toBe(false);
  });

  it("cancels an unanswered request when a newer one arrives", async () => {
    const { confirm, view } = mountConfirm();
    let first: Promise<boolean> | undefined;
    let second: Promise<boolean> | undefined;
    act(() => {
      first = confirm().confirmAction(revoke("First"));
      second = confirm().confirmAction(revoke("Second"));
    });
    expect(await first).toBe(false);
    expect(view.getByRole("dialog", { name: "Revoke Second?" })).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Revoke" }));
    expect(await second).toBe(true);
  });

  it("offers no free-form question", () => {
    const { confirm } = mountConfirm();
    // @ts-expect-error every question comes from a helper, which brings the wording
    const typeCheck = () => confirm()({ title: "Sure?" });
    expect(typeCheck).toThrow();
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

describe("useConfirm helpers", () => {
  it("confirmDelete asks one question with the same verb on the button", async () => {
    const { confirm, view } = mountConfirm();
    let result: Promise<boolean> | undefined;
    act(() => {
      result = confirm().confirmDelete({
        type: "team",
        name: "Payments",
        loses: "Its members lose the access it gives them",
      });
    });
    expect(view.getByRole("dialog", { name: "Delete Payments?" })).toBeTruthy();
    expect(
      view.getByText("Its members lose the access it gives them. This cannot be undone."),
    ).toBeTruthy();
    const button = view.getByRole("button", { name: "Delete team" });
    expect(button.className).toContain("bg-destructive");
    fireEvent.click(button);
    expect(await result).toBe(true);
  });

  it("confirmDelete requires the name and what is lost", () => {
    const { confirm } = mountConfirm();
    // Never called: the compiler is the check.
    const typeCheck = () => {
      // @ts-expect-error `loses` is missing
      void confirm().confirmDelete({ type: "team", name: "Payments" });
      // @ts-expect-error `name` is missing
      void confirm().confirmDelete({ type: "team", loses: "Everything." });
      // @ts-expect-error not on the fixed list
      void confirm().confirmAction({ action: "nuke", name: "Payments", effect: "Gone." });
    };
    expect(typeCheck).toBeFunction();
  });

  it("typeToConfirm asks for the name once, in the dialog", () => {
    const { confirm, view } = mountConfirm();
    act(() => {
      void confirm().confirmDelete({
        type: "system",
        name: "checkout",
        loses: "Its history goes with it.",
        typeToConfirm: true,
      });
    });
    const button = view.getByRole("button", { name: "Delete system" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(view.getAllByRole("textbox")).toHaveLength(1);
    fireEvent.input(view.getByRole("textbox"), { target: { value: "checkout" } });
    // The field has the focus, where React in the test DOM reads the value on key up.
    fireEvent.keyUp(view.getByRole("textbox"));
    expect(button.hasAttribute("disabled")).toBe(false);
  });

  it("stays open while `run` runs, ignores Escape, and resolves when it is done", async () => {
    const { confirm, view } = mountConfirm();
    let finish = () => {};
    const run = mock(() => new Promise<void>((resolve) => (finish = resolve)));
    let result: Promise<boolean> | undefined;
    act(() => {
      result = confirm().confirmAction({
        action: "revoke",
        type: "token",
        name: "CI",
        effect: "Scripts that use it stop working at once.",
        run,
      });
    });
    fireEvent.click(view.getByRole("button", { name: "Revoke token" }));
    expect(view.getByRole("button", { name: "Revoking..." })).toBeTruthy();
    fireEvent.keyDown(view.getByRole("dialog"), { key: "Escape" });
    expect(view.getByRole("dialog")).toBeTruthy();
    // A second question must not take the dialog away from a running action.
    expect(await confirm().confirmDiscard()).toBe(false);
    await act(async () => finish());
    expect(await result).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
  });

  it("shows why it failed and lets the user try again", async () => {
    const { confirm, view } = mountConfirm();
    let attempts = 0;
    let result: Promise<boolean> | undefined;
    act(() => {
      result = confirm().confirmDelete({
        type: "team",
        name: "Payments",
        loses: "Its members lose access.",
        run: async () => {
          attempts += 1;
          if (attempts === 1) throw new Error("The team still owns 2 systems.");
        },
      });
    });
    fireEvent.click(view.getByRole("button", { name: "Delete team" }));
    expect((await view.findByRole("alert")).textContent).toBe("The team still owns 2 systems.");
    fireEvent.click(view.getByRole("button", { name: "Delete team" }));
    expect(await result).toBe(true);
  });

  it("keeps the focus on staying when a value was not copied", () => {
    const { confirm, view } = mountConfirm();
    act(() => {
      void confirm().confirmAction({
        action: "closeUncopied",
        name: "the token",
        effect: "You will not see it again.",
      });
    });
    expect(view.getByRole("dialog", { name: "Close without copying the token?" })).toBeTruthy();
    expect(document.activeElement).toBe(view.getByRole("button", { name: "Go back" }));
  });

  it("confirmDiscard makes staying the main, focused answer", async () => {
    const { confirm, view } = mountConfirm();
    let result: Promise<boolean> | undefined;
    act(() => {
      result = confirm().confirmDiscard();
    });
    expect(view.getByText("Your changes are not saved.")).toBeTruthy();
    const stay = view.getByRole("button", { name: "Keep editing" });
    expect(document.activeElement).toBe(stay);
    fireEvent.click(stay);
    expect(await result).toBe(false);
  });
});
