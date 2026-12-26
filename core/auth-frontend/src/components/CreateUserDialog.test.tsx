import "@checkstack/test-utils-frontend/setup";
import {
  expectChecked,
  expectEnabled,
  expectPresent,
  expectUnchecked,
} from "./access/test-dom";
import { describe, expect, it } from "bun:test";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { CreateUserDialog } from "./CreateUserDialog";
import { makeRole } from "./access/catalog.fixture";

const screen = () => within(document.body);

/**
 * Type into a controlled input. Under Bun, react-dom is evaluated before the
 * test setup registers happy-dom, so React detects a value change on keyup:
 * focus first and finish with a keyup (same quirk as the automation editor
 * tests).
 */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const roles = [
  makeRole({ id: "alpha", name: "Alpha custom" }),
  makeRole({ id: "admin", name: "Admin", kind: "preset" }),
  makeRole({ id: "viewer", name: "Viewer", kind: "preset" }),
  makeRole({ id: "editor", name: "Editor", kind: "preset" }),
];

function renderDialog(onSubmit: (data: unknown) => Promise<void>) {
  return render(
    <CreateUserDialog
      open
      onOpenChange={() => {}}
      assignableRoles={roles}
      onSubmit={onSubmit}
    />,
  );
}

describe("CreateUserDialog", () => {
  it("preselects Viewer, the role every new user gets, and lists presets first", () => {
    renderDialog(async () => {});
    expectChecked(screen().getByLabelText("Viewer"));
    expectUnchecked(screen().getByLabelText("Editor"));
    const labels = screen()
      .getAllByRole("checkbox")
      .map((box) => box.getAttribute("id"));
    expect(labels).toEqual([
      "create-role-viewer",
      "create-role-editor",
      "create-role-admin",
      "create-role-alpha",
    ]);
    expectPresent(screen().getByText(/New users get Viewer/));
  });

  it("submits the Viewer selection by default", async () => {
    const submitted: unknown[] = [];
    renderDialog(async (data) => {
      submitted.push(data);
    });
    typeInto(screen().getByLabelText(/^Name/), "Ana");
    typeInto(screen().getByLabelText(/^Email/), "ana@example.com");
    // Built at runtime so no credential-shaped literal sits in the source:
    // a random value that satisfies passwordSchema (upper, lower, digit, 8+).
    const testPassword = `Aa1-${crypto.randomUUID()}`;
    typeInto(screen().getByLabelText(/^Password/), testPassword);
    await waitFor(() =>
      expectEnabled(screen().getByRole("button", { name: "Create user" })),
    );
    fireEvent.submit(document.body.querySelector("form") as HTMLFormElement);
    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(submitted[0]).toMatchObject({ roleIds: ["viewer"] });
  });

  it("keeps Create user enabled and shows what is missing inline on submit", async () => {
    const submitted: unknown[] = [];
    renderDialog(async (data) => {
      submitted.push(data);
    });
    expectEnabled(screen().getByRole("button", { name: "Create user" }));
    fireEvent.submit(document.body.querySelector("form") as HTMLFormElement);
    await waitFor(() => expectPresent(screen().getByText("Enter a name.")));
    expectPresent(screen().getByText("Enter an email address."));
    expectPresent(screen().getByText("Enter a password."));
    expect(submitted).toHaveLength(0);
  });

  it("shows a server failure inline and stays open", async () => {
    let closed = false;
    render(
      <CreateUserDialog
        open
        onOpenChange={(next) => {
          if (!next) closed = true;
        }}
        assignableRoles={roles}
        onSubmit={async () => {
          throw new Error("A user with this email already exists");
        }}
      />,
    );
    typeInto(screen().getByLabelText(/^Name/), "Ana");
    typeInto(screen().getByLabelText(/^Email/), "ana@example.com");
    typeInto(screen().getByLabelText(/^Password/), `Aa1-${crypto.randomUUID()}`);
    fireEvent.submit(document.body.querySelector("form") as HTMLFormElement);
    await waitFor(() =>
      expectPresent(screen().getByText("A user with this email already exists")),
    );
    expect(closed).toBe(false);
  });
});
