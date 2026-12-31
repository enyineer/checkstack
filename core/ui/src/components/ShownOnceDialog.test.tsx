import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { CopyableValue } from "./CopyableValue";
import { ConfirmProvider } from "./ConfirmProvider";
import { ShownOnceDialog } from "./ShownOnceDialog";
import { ToastProvider } from "./ToastProvider";

afterEach(cleanup);

function setup() {
  const onClose = mock(() => {});
  const view = render(
    <ToastProvider>
      <ConfirmProvider>
        <ShownOnceDialog
          open
          onOpenChange={onClose}
          noun="token"
          value="cst_example"
          hint="Set it on the satellite."
          details={[{ label: "Client ID", value: "client-1" }]}
          command={{ label: "Command", code: "run --token cst_example", note: <p>Needs Docker.</p> }}
        />
      </ConfirmProvider>
    </ToastProvider>,
  );
  return { onClose, view };
}

describe("ShownOnceDialog", () => {
  it("says it once, shows the value and has one button", () => {
    const { view } = setup();
    const dialog = view.getByRole("dialog", { name: "Copy your token now" });
    expect(dialog.textContent?.match(/not see it again/g)).toHaveLength(1);
    expect(view.getByText("cst_example")).toBeTruthy();
    expect(view.getByText("client-1")).toBeTruthy();
    expect(dialog.querySelectorAll("[data-dialog-footer] button")).toHaveLength(1);
  });

  it("explains the command right under it", () => {
    const { view } = setup();
    const command = view.getByText("run --token cst_example");
    const note = view.getByText("Needs Docker.");
    expect(command.compareDocumentPosition(note)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("closes at once with the button", () => {
    const { onClose, view } = setup();
    fireEvent.click(view.getByRole("button", { name: "I have saved it" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("asks before it is closed any other way while nothing was copied", async () => {
    const { onClose, view } = setup();
    fireEvent.click(view.getByRole("button", { name: "Close" }));
    expect(await view.findByText("Close without copying the token?")).toBeTruthy();
    const back = view.getByRole("button", { name: "Go back" });
    expect(document.activeElement).toBe(back);
    fireEvent.click(back);
    await waitFor(() => expect(view.queryByText("Close without copying the token?")).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect(view.getByText("cst_example")).toBeTruthy();
  });

  it("does not ask after the value was copied by hand", () => {
    const { onClose, view } = setup();
    fireEvent.copy(view.getByText("cst_example"));
    fireEvent.click(view.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("counts the command as a copy of the value, but not the client id", async () => {
    const first = setup();
    fireEvent.copy(first.view.getByText("client-1"));
    fireEvent.click(first.view.getByRole("button", { name: "Close" }));
    expect(await first.view.findByText("Close without copying the token?")).toBeTruthy();
    cleanup();
    const second = setup();
    fireEvent.copy(second.view.getByRole("region", { name: "Command" }));
    fireEvent.click(second.view.getByRole("button", { name: "Close" }));
    expect(second.onClose).toHaveBeenCalledTimes(1);
  });

  it("lets a snippet in the body count as a copy", () => {
    const onClose = mock(() => {});
    const view = render(
      <ToastProvider>
        <ConfirmProvider>
          <ShownOnceDialog open onOpenChange={onClose} noun="ping URL" value="https://x/abc">
            {({ markCopied }) => <CopyableValue noun="curl" value="curl https://x/abc" onCopied={markCopied} />}
          </ShownOnceDialog>
        </ConfirmProvider>
      </ToastProvider>,
    );
    fireEvent.copy(view.getByText("curl https://x/abc"));
    fireEvent.click(view.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
