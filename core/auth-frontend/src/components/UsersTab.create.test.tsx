import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, fireEvent, within } from "@testing-library/react";
import { AuthApi } from "@checkstack/auth-common";
import {
  cleanup,
  mockApi,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { PageLayout } from "@checkstack/ui";
import { UsersTab } from "./UsersTab";
import { makeRole } from "./access/catalog.fixture";
import type { AuthStrategy } from "../api";

afterEach(() => cleanup());

const screen = () => within(document.body);

/** Type into a controlled input (Bun + React quirk: finish with a keyup). */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const roles = [makeRole({ id: "viewer", name: "Viewer", kind: "preset" })];
const strategies: AuthStrategy[] = [
  {
    id: "credential",
    label: "Email and password",
    kind: "local-credential",
    enabled: true,
    configured: true,
    configVersion: 1,
    configSchema: {},
    userCount: 0,
    storedSecretFields: [],
    setupUrls: [],
    testable: false,
  },
];

async function createUserThatFails() {
  await renderPlugin({
    ui: (
      <PageLayout title="Users">
        <UsersTab
          users={[]}
          roles={roles}
          strategies={strategies}
          currentUserId="me"
          canReadUsers
          canReadRoles
          canReadTeams
        />
      </PageLayout>
    ),
    apis: [
      mockApi(AuthApi, {
        createCredentialUser: async () => {
          throw new Error("A user with this email already exists");
        },
      }),
    ],
  });
  fireEvent.click(await screen().findByRole("button", { name: "New user" }));
  typeInto(screen().getByLabelText(/^Name/), "Ana");
  typeInto(screen().getByLabelText(/^Email/), "ana@example.com");
  // Built at runtime so no credential-shaped literal sits in the source.
  typeInto(screen().getByLabelText(/^Password/), `Aa1-${crypto.randomUUID()}`);
  fireEvent.submit(document.body.querySelector("form") as HTMLFormElement);
}

describe("UsersTab create user", () => {
  it("shows a failed create inline in the dialog, with no extra toast", async () => {
    await createUserThatFails();
    await waitFor(() =>
      expect(
        screen().getAllByText(/A user with this email already exists/),
      ).toHaveLength(1),
    );
    expect(screen().queryByText(/Failed to create user/)).toBeNull();
    // The dialog stays open with the values, so the person can fix and retry.
    expect(screen().getByRole("dialog")).toBeTruthy();
  });
});
