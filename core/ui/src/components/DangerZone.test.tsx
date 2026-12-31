import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { ConfirmProvider } from "./ConfirmProvider";
import { DangerZone } from "./DangerZone";

afterEach(cleanup);

function setup({ onConfirm = () => {}, pending = false } = {}) {
  return render(
    <ConfirmProvider>
      <DangerZone
        description="Deleting removes everything."
        actionLabel="Delete stream"
        confirm={{ type: "stream", name: "checkout-logs", loses: "Its lines are deleted." }}
        onConfirm={onConfirm}
        pending={pending}
      />
    </ConfirmProvider>,
  );
}

describe("DangerZone", () => {
  it("is a named section with an outlined destructive action", () => {
    const { getByRole } = setup();
    expect(getByRole("heading", { name: "Danger zone" })).toBeTruthy();
    expect(getByRole("button", { name: "Delete stream" }).className).toContain("border-status-down");
  });

  it("runs the action only after the user confirms", async () => {
    const onConfirm = mock(() => {});
    const { getByRole } = setup({ onConfirm });
    fireEvent.click(getByRole("button", { name: "Delete stream" }));
    expect(onConfirm).not.toHaveBeenCalled();
    const dialog = await waitFor(() => getByRole("dialog", { name: "Delete checkout-logs?" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete stream" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
  });

  it("does nothing when the user cancels", async () => {
    const onConfirm = mock(() => {});
    const { getByRole } = setup({ onConfirm });
    fireEvent.click(getByRole("button", { name: "Delete stream" }));
    fireEvent.click(await waitFor(() => getByRole("button", { name: "Cancel" })));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("disables the action while pending", () => {
    const { getByRole } = setup({ pending: true });
    expect((getByRole("button", { name: "Delete stream" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("builds the question from delete facts and runs the delete inside the dialog", async () => {
    let finish = () => {};
    const onConfirm = mock(() => new Promise<void>((resolve) => (finish = resolve)));
    const { getByRole, queryByRole } = render(
      <ConfirmProvider>
        <DangerZone
          description="Deleting removes everything."
          actionLabel="Delete stream"
          confirm={{ type: "log stream", name: "checkout-logs", loses: "Its logs are deleted." }}
          onConfirm={onConfirm}
        />
      </ConfirmProvider>,
    );
    fireEvent.click(getByRole("button", { name: "Delete stream" }));
    expect(getByRole("dialog", { name: "Delete checkout-logs?" })).toBeTruthy();
    fireEvent.click(getByRole("button", { name: "Delete log stream" }));
    expect(getByRole("button", { name: "Deleting..." })).toBeTruthy();
    finish();
    await waitFor(() => expect(queryByRole("dialog")).toBeNull());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
