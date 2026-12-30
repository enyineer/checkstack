import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { fireEvent, within } from "@testing-library/react";
import { AuthApi } from "@checkstack/auth-common";
import {
  cleanup,
  mockApi,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { PageLayout } from "@checkstack/ui";
import { UsersTab } from "./UsersTab";

afterEach(() => cleanup());

const screen = () => within(document.body);
const person = (id: string, name: string, disabled: boolean) => ({
  id,
  name,
  email: `${id}@example.com`,
  roles: [],
  emailVerified: true,
  disabled,
});

async function openMenu() {
  const calls: unknown[] = [];
  await renderPlugin({
    ui: (
      <PageLayout title="Users">
        <UsersTab
          users={[person("ana", "Ana", false), person("bo", "Bo", true)]}
          roles={[]}
          strategies={[]}
          currentUserId="me"
          canReadUsers
          canReadRoles
          canReadTeams
        />
      </PageLayout>
    ),
    apis: [
      mockApi(AuthApi, {
        setUserDisabled: async (input: { userId: string; disabled: boolean }) => {
          calls.push(input);
          return { disabled: input.disabled };
        },
        listUserAccessTokens: async () => ({
          tokens: [
            {
              id: "t1",
              name: "CI token",
              prefix: "ckpat_ab",
              createdAt: new Date(),
              expiresAt: new Date(Date.now() + 86_400_000),
              lastUsedAt: null,
              revokedAt: null,
              status: "active",
            },
          ],
        }),
        revokeUserAccessTokens: async (input: { userId: string; tokenId?: string }) => {
          calls.push(input);
          return { revoked: 1 };
        },
      }),
    ],
  });
  return { calls };
}

/** Open a row's menu and click one of its entries. */
async function choose({ name, item }: { name: string; item: string }) {
  fireEvent.click(await screen().findByRole("button", { name: `More actions for ${name}` }));
  fireEvent.click(await screen().findByRole("menuitem", { name: item }));
}

describe("disabling a user", () => {
  it("marks a disabled account and disables another after a question", async () => {
    const { calls } = await openMenu();
    expect(screen().getAllByText("Disabled").length).toBeGreaterThan(0);

    await choose({ name: "Ana", item: "Disable user" });
    expect(calls).toEqual([]);
    fireEvent.click(await screen().findByRole("button", { name: "Disable user" }));
    await waitFor(() => expect(calls).toEqual([{ userId: "ana", disabled: true }]));
  });

  it("enables without asking", async () => {
    const { calls } = await openMenu();
    await choose({ name: "Bo", item: "Enable user" });
    await waitFor(() => expect(calls).toEqual([{ userId: "bo", disabled: false }]));
  });
});

describe("another user's API tokens", () => {
  it("revokes all of them after a question", async () => {
    const { calls } = await openMenu();
    await choose({ name: "Ana", item: "View API tokens" });
    await screen().findAllByText("CI token");
    fireEvent.click(screen().getByRole("button", { name: "Revoke all" }));
    expect(calls).toEqual([]);
    fireEvent.click(await screen().findByRole("button", { name: "Revoke all tokens" }));
    await waitFor(() => expect(calls).toEqual([{ userId: "ana", tokenId: undefined }]));
  });
});
