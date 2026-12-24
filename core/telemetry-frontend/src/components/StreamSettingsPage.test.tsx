import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { useState } from "react";
import { act, fireEvent } from "@testing-library/react";
import { cleanup, renderPlugin, waitFor } from "@checkstack/test-utils-frontend";
import { StreamSettingsPage, useStreamSettingsPart } from "./StreamSettingsPage";

afterEach(() => cleanup());

/** A section with one text field and its own save call. */
function Part({
  id,
  canSave = true,
  onSave,
}: {
  id: string;
  canSave?: boolean;
  onSave: (value: string) => Promise<boolean>;
}) {
  const [stored, setStored] = useState("");
  const [value, setValue] = useState("");
  useStreamSettingsPart({
    id,
    dirty: value !== stored,
    canSave,
    save: async () => {
      const ok = await onSave(value);
      if (ok) setStored(value);
      return ok;
    },
    reset: () => setValue(stored),
  });
  return <input aria-label={id} value={value} onChange={(event) => setValue(event.target.value)} />;
}

/** Type into a controlled input (happy-dom needs focus first and a keyup). */
const type = (element: HTMLElement, value: string) => {
  act(() => {
    element.focus();
    fireEvent.focusIn(element);
  });
  fireEvent.change(element, { target: { value } });
  fireEvent.keyUp(element);
};

describe("StreamSettingsPage: one save bar for all sections (DEF-59)", () => {
  it("saves every changed section, and only those, with one click", async () => {
    const saved: string[] = [];
    const save = (id: string) => async (value: string) => {
      saved.push(`${id}=${value}`);
      return true;
    };
    const view = await renderPlugin({
      ui: (
        <StreamSettingsPage>
          <Part id="details" onSave={save("details")} />
          <Part id="systems" onSave={save("systems")} />
          <Part id="severity" onSave={save("severity")} />
        </StreamSettingsPage>
      ),
    });
    expect(view.getAllByRole("button", { name: /Save changes|No changes/ })).toHaveLength(1);
    type(view.getByLabelText("details"), "a");
    type(view.getByLabelText("severity"), "c");
    fireEvent.click(await view.findByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(saved).toEqual(["details=a", "severity=c"]));
    await waitFor(() => expect(view.queryByRole("button", { name: "Save changes" })).toBeNull());
  });

  it("keeps a section that was not saved, so the next click tries only that one", async () => {
    const saved: string[] = [];
    let works = false;
    const view = await renderPlugin({
      ui: (
        <StreamSettingsPage>
          <Part
            id="details"
            onSave={async () => {
              saved.push("details");
              return true;
            }}
          />
          <Part
            id="systems"
            onSave={async () => {
              saved.push("systems");
              return works;
            }}
          />
        </StreamSettingsPage>
      ),
    });
    type(view.getByLabelText("details"), "a");
    type(view.getByLabelText("systems"), "b");
    fireEvent.click(await view.findByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(saved).toEqual(["details", "systems"]));
    works = true;
    const again = await view.findByRole("button", { name: "Save changes" });
    await waitFor(() => expect(again.hasAttribute("disabled")).toBe(false));
    fireEvent.click(again);
    await waitFor(() => expect(saved).toEqual(["details", "systems", "systems"]));
  });

  it("has no bar when the reader may change nothing", async () => {
    const view = await renderPlugin({
      ui: (
        <StreamSettingsPage>
          <Part id="details" canSave={false} onSave={async () => true} />
        </StreamSettingsPage>
      ),
    });
    expect(view.queryByRole("button", { name: /Save|No changes/ })).toBeNull();
  });
});
