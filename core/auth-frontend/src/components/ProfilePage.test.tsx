import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, expect, it, mock } from "bun:test";
import {
  act,
  adminPersona,
  cleanup,
  fireEvent,
  mockApi,
  renderPlugin,
  typeInto,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { AuthApi } from "@checkstack/auth-common";
import * as realAuthClient from "../lib/auth-client";

const realModule = { ...realAuthClient };
const session = { session: { id: "s" }, user: { id: "user-1", name: "Ada", email: "ada@example.com" } };
const client = {
  useSession: () => ({ data: session, isPending: false, error: null, refetch: async () => {} }),
};
mock.module("../lib/auth-client", () => ({ getAuthClientLazy: () => client }));
afterAll(() => {
  mock.module("../lib/auth-client", () => realModule);
});

const { SessionProvider } = await import("../lib/SessionProvider");
const { ProfilePage } = await import("./ProfilePage");

afterEach(cleanup);

it("keeps what is typed while the profile is saved as an unsaved edit", async () => {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const profile = {
    id: "user-1",
    name: "Ada",
    email: "ada@example.com",
    hasCredentialAccount: true,
    emailVerified: true,
    emailIsPlaceholder: false,
  };
  const view = await renderPlugin({
    ui: (
      <SessionProvider>
        <ProfilePage />
      </SessionProvider>
    ),
    as: adminPersona(),
    apis: [
      mockApi(AuthApi, {
        getCurrentUserProfile: async () => ({ ...profile }),
        updateCurrentUser: async ({ name }) => {
          await held;
          profile.name = name ?? profile.name;
        },
      }),
    ],
  });
  const name = async () => (await view.findByLabelText("Display name")) as HTMLInputElement;
  await waitFor(async () => expect((await name()).value).toBe("Ada"));
  typeInto({ element: await name(), value: "Sent" });
  fireEvent.click(await view.findByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(view.calls.some((call) => call.procedure === "updateCurrentUser")).toBe(true),
  );
  typeInto({ element: await name(), value: "Typed meanwhile" });
  await act(async () => {
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(profile.name).toBe("Sent");
  expect((await name()).value).toBe("Typed meanwhile");
  expect(view.getByRole("button", { name: "Save changes" })).toBeTruthy();
});
