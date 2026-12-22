import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { ConfirmProvider } from "./ConfirmProvider";
import { DangerZone } from "./DangerZone";

afterEach(cleanup);

function setup({ onConfirm = () => {}, pending = false } = {}) {
  return render(
    <ConfirmProvider>
      <DangerZone
        description="Deleting removes everything."
        actionLabel="Delete stream"
        confirm={{ title: "Delete stream?", confirmLabel: "Delete" }}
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
    fireEvent.click(await waitFor(() => getByRole("button", { name: "Delete" })));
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
});
