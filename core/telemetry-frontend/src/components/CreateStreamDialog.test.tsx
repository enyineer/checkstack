import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { z } from "zod";
import { act, fireEvent, within } from "@testing-library/react";
import { defineForm } from "@checkstack/common";
import {
  STREAM_DETAILS_SECTION,
  streamDetailsShape,
} from "@checkstack/telemetry-common";
import {
  cleanup,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { CreateStreamDialog, type CreateStreamInput } from "./CreateStreamDialog";

afterEach(() => cleanup());

// The details form without the environment picker (that one needs the catalog).
const form = defineForm(z.object(streamDetailsShape()), {
  sections: [STREAM_DETAILS_SECTION],
});

const body = () => within(document.body);

/** Type into a controlled input (Bun + React quirk: finish with a keyup). */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

async function renderDialog({
  onCreate,
  formError = null,
}: {
  onCreate: (input: CreateStreamInput) => Promise<unknown>;
  formError?: string | null;
}) {
  return renderPlugin({
    ui: (
      <CreateStreamDialog
        open
        onOpenChange={() => {}}
        kind="log"
        description="Receives your logs."
        form={form}
        idPrefix="test-create"
        allowGlobal
        creating={false}
        teamError={null}
        formError={formError}
        onTeamChange={() => {}}
        onCreate={onCreate}
      />
    ),
  });
}

describe("CreateStreamDialog", () => {
  it("titles the dialog with the kind and labels the submit with the action", async () => {
    await renderDialog({ onCreate: async () => ({}) });
    expect(body().getByRole("heading", { name: "New log stream" })).toBeTruthy();
    expect(body().getByRole("button", { name: "Create stream" })).toBeTruthy();
    expect(body().getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("keeps Create enabled and explains a missing name inline", async () => {
    const created: CreateStreamInput[] = [];
    await renderDialog({
      onCreate: async (input) => {
        created.push(input);
      },
    });
    const create = body().getByRole("button", { name: "Create stream" });
    expect(create.hasAttribute("disabled")).toBe(false);
    fireEvent.click(create);
    await waitFor(() => expect(body().getByText("Fix 1 problem to save")).toBeTruthy());
    expect(created).toEqual([]);
  });

  // The DOM test environment does not run the browser's implicit submission
  // (Enter in a single-line field presses the form's default button), so the
  // test pins what makes it work in a browser: the footer button is a submit
  // button owned by the name field's form, i.e. that form's default button.
  it("makes Create the default button of the form, so Enter in the name field submits", async () => {
    const created: CreateStreamInput[] = [];
    await renderDialog({
      onCreate: async (input) => {
        created.push(input);
      },
    });
    const name = document.querySelector<HTMLInputElement>("#test-create-name");
    expect(name).not.toBeNull();
    if (!name) return;
    typeInto(name, "checkout");
    const create = body().getByRole<HTMLButtonElement>("button", { name: "Create stream" });
    expect(create.type).toBe("submit");
    expect(name.form).not.toBeNull();
    expect(create.form).toBe(name.form);
    act(() => name.form?.requestSubmit(create));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({ name: "checkout" });
  });

  it("submits through the footer button", async () => {
    const created: CreateStreamInput[] = [];
    await renderDialog({
      onCreate: async (input) => {
        created.push(input);
      },
    });
    const name = document.querySelector<HTMLInputElement>("#test-create-name");
    if (!name) throw new Error("name field missing");
    typeInto(name, "payments");
    fireEvent.click(body().getByRole("button", { name: "Create stream" }));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({ name: "payments" });
  });

  it("shows a server error inside the dialog", async () => {
    await renderDialog({ onCreate: async () => ({}), formError: "Name already taken" });
    expect(body().getByText("Name already taken")).toBeTruthy();
  });
});
