import "@checkstack/test-utils-frontend/setup";
import { describe, it, expect, mock } from "bun:test";
import { fireEvent, waitFor } from "@testing-library/react";
import { render } from "@checkstack/test-utils-frontend";
import { ConfirmProvider } from "@checkstack/ui";
import { StreamDangerZone } from "./StreamDangerZone";

function setup({ onDelete }: { onDelete: () => void }) {
  return render(
    <ConfirmProvider>
      <StreamDangerZone
        streamName="prod-logs"
        owned="log line and source token"
        description="Deleting a stream removes its logs."
        pending={false}
        onDelete={onDelete}
      />
    </ConfirmProvider>,
  );
}

describe("StreamDangerZone", () => {
  it("opens a typed-name confirmation naming the stream and its cascade, gated until typed", async () => {
    const onDelete = mock(() => {});
    const { getByRole } = setup({ onDelete });
    fireEvent.click(getByRole("button", { name: "Delete stream" }));
    const dialog = await waitFor(() => getByRole("dialog"));
    expect(dialog.textContent).toContain("Delete prod-logs");
    expect(dialog.textContent).toContain("every log line and source token it owns");
    expect(dialog.textContent).toContain("Type prod-logs to confirm");
    const confirm = Array.from(dialog.querySelectorAll("button")).find(
      (b) => b.textContent === "Delete stream",
    );
    expect(confirm?.disabled).toBe(true);
    expect(onDelete).not.toHaveBeenCalled();
  });
});
