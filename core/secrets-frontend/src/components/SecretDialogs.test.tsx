import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  act,
  cleanup,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import {
  AddSecretDialog,
  ReplaceValueDialog,
  ReplacementScheduleDialog,
} from "./SecretDialogs";

afterEach(() => cleanup());

/**
 * Type into a controlled input with plain DOM events (this package has no
 * direct testing-library dependency): set the native value, then fire the
 * events React listens to. Bun + React quirk: finish with a keyup.
 */
function typeInto(el: HTMLInputElement, value: string): void {
  act(() => {
    el.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
  });
}

function click(el: HTMLElement): void {
  act(() => {
    el.click();
  });
}

function submit(form: HTMLFormElement): void {
  act(() => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

const field = (id: string): HTMLInputElement => {
  const el = document.querySelector<HTMLInputElement>(`#${id}`);
  if (!el) throw new Error(`missing #${id}`);
  return el;
};

type AddInput = Parameters<React.ComponentProps<typeof AddSecretDialog>["onSubmit"]>[0];

async function renderAdd({
  onSubmit,
  error = null,
}: {
  onSubmit: (input: AddInput) => void;
  error?: string | null;
}) {
  return renderPlugin({
    ui: (
      <AddSecretDialog
        open
        onOpenChange={() => {}}
        allowGlobal
        saving={false}
        error={error}
        ownerError={null}
        onSubmit={onSubmit}
      />
    ),
  });
}

describe("AddSecretDialog", () => {
  it("keeps New secret enabled and shows what is missing inline", async () => {
    const submitted: AddInput[] = [];
    const view = await renderAdd({ onSubmit: (input) => submitted.push(input) });
    const add = view.getByRole("button", { name: "Create secret" });
    expect(add.hasAttribute("disabled")).toBe(false);
    click(add);
    await waitFor(() => expect(view.getByText("Enter a name.")).toBeTruthy());
    expect(view.getByText("Enter the secret value.")).toBeTruthy();
    expect(submitted).toEqual([]);
  });

  it("submits on Enter with the trimmed name and the number of days", async () => {
    const submitted: AddInput[] = [];
    await renderAdd({ onSubmit: (input) => submitted.push(input) });
    typeInto(field("secret-name"), " jira_token ");
    typeInto(field("secret-value"), "s3cr3t-value");
    typeInto(field("field-rotate-every-days"), "90");
    const form = field("secret-name").closest("form");
    if (!form) throw new Error("missing form");
    submit(form);
    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(submitted[0]).toMatchObject({ name: "jira_token", rotateEveryDays: 90 });
  });

  it("shows the server error inside the dialog", async () => {
    const view = await renderAdd({
      onSubmit: () => {},
      error: "A secret with this name already exists",
    });
    expect(view.getByText("A secret with this name already exists")).toBeTruthy();
  });
});

describe("ReplaceValueDialog", () => {
  it("asks for the new value instead of saving an empty one", async () => {
    const rotated: string[] = [];
    const view = await renderPlugin({
      ui: (
        <ReplaceValueDialog
          name="jira_token"
          usedByCount={0}
          saving={false}
          error={null}
          onClose={() => {}}
          onSubmit={(value) => rotated.push(value)}
        />
      ),
    });
    click(view.getByRole("button", { name: "Replace value" }));
    await waitFor(() => expect(view.getByText("Enter the new value.")).toBeTruthy());
    expect(rotated).toEqual([]);
    typeInto(field("rotate-value"), "next-value");
    click(view.getByRole("button", { name: "Replace value" }));
    await waitFor(() => expect(rotated).toEqual(["next-value"]));
  });

  it("shows the server error inside the dialog", async () => {
    const view = await renderPlugin({
      ui: (
        <ReplaceValueDialog
          name="jira_token"
          usedByCount={0}
          saving={false}
          error="You manage values in the external store."
          onClose={() => {}}
          onSubmit={() => {}}
        />
      ),
    });
    expect(view.getByText("You manage values in the external store.")).toBeTruthy();
  });
});

describe("ReplacementScheduleDialog", () => {
  it("saves the parsed period", async () => {
    const saved: Array<number | null> = [];
    const view = await renderPlugin({
      ui: (
        <ReplacementScheduleDialog
          name="jira_token"
          current={30}
          saving={false}
          error={null}
          onClose={() => {}}
          onSubmit={(days) => saved.push(days)}
        />
      ),
    });
    typeInto(field("policy-days"), "90");
    click(view.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(saved).toEqual([90]));
  });

  it("shows the server error inside the dialog", async () => {
    const view = await renderPlugin({
      ui: (
        <ReplacementScheduleDialog
          name="jira_token"
          current={null}
          saving={false}
          error="Secret jira_token not found"
          onClose={() => {}}
          onSubmit={() => {}}
        />
      ),
    });
    expect(view.getByText("Secret jira_token not found")).toBeTruthy();
  });
});
