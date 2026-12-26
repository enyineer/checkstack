import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { fireEvent, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { createApiRef } from "@checkstack/frontend-api";
import {
  cleanup,
  guestPersona,
  mockApi,
  provideApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { GitOpsApi, gitopsAccess } from "@checkstack/gitops-common";
import { SettingsPageLayout } from "@checkstack/ui";
import { ProviderList } from "./ProviderList";

afterEach(() => cleanup());

const ruleId = (rule: { pluginId: string; id: string }) =>
  `${rule.pluginId}.${rule.id}`;
const READ = ruleId(gitopsAccess.provider.read);
const OPERATE = ruleId(gitopsAccess.provider.operate);
const MANAGE = ruleId(gitopsAccess.provider.manage);

const provider = {
  id: "p1",
  type: "github",
  target: "acme/platform",
  pathPattern: "checkstack/**/*.yaml",
  baseUrl: null,
  hasAuthToken: true,
  syncInterval: 300,
  deletionPolicy: "orphan" as const,
  config: {},
  lastSyncAt: null,
  lastSyncError: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
};

/**
 * The "New provider" tip reads the session through the auth api (`auth.api`);
 * signed out here, so it never reads the dismissed tips.
 */
const sessionRef = createApiRef<{
  useSession: () => { data: null; isPending: boolean };
}>({ plugin: { pluginId: "auth" }, id: "api" });
const signedOutSession = provideApi(sessionRef, {
  useSession: () => ({ data: null, isPending: false }),
});

function renderList({
  rules,
  listProviders = async () => [provider],
  deleteProvider = async () => ({ success: true }),
}: {
  rules: readonly string[];
  listProviders?: () => Promise<(typeof provider)[]>;
  deleteProvider?: () => Promise<{ success: boolean }>;
}) {
  return renderPlugin({
    ui: <ProviderList />,
    as: userPersona({ rules }),
    overrides: [signedOutSession],
    apis: [mockApi(GitOpsApi, { listProviders, deleteProvider })],
  });
}

const rowButtons = (view: Awaited<ReturnType<typeof renderList>>, verb: string) =>
  view.queryAllByLabelText(new RegExp(`^${verb} `));

describe("ProviderList: sync (operate) vs edit and delete (manage)", () => {
  it("shows no row actions to a reader", async () => {
    const view = await renderList({ rules: [READ] });
    expect((await view.findAllByText("acme/platform")).length).toBeGreaterThan(0);
    expect(rowButtons(view, "Sync now")).toHaveLength(0);
    expect(rowButtons(view, "Edit")).toHaveLength(0);
    expect(view.queryAllByLabelText(/^More actions for /)).toHaveLength(0);
  });

  it("lets an operator sync a provider but not edit or delete it", async () => {
    const view = await renderList({ rules: [OPERATE] });
    expect((await view.findAllByLabelText(/^Sync now /)).length).toBeGreaterThan(0);
    expect(rowButtons(view, "Edit")).toHaveLength(0);
    expect(view.queryAllByLabelText(/^More actions for /)).toHaveLength(0);
  });

  it("lets a manager edit, and sync and delete from the menu", async () => {
    const view = await renderList({ rules: [MANAGE] });
    expect((await view.findAllByLabelText(/^Edit /)).length).toBeGreaterThan(0);
    fireEvent.click(view.getAllByLabelText(/^More actions for /)[0]!);
    expect(await view.findByRole("menuitem", { name: /Sync now/ })).toBeTruthy();
    expect(view.getByRole("menuitem", { name: /Delete/ })).toBeTruthy();
  });
});

describe("ProviderList: deleting asks for confirmation first", () => {
  const deleteCalls = (view: Awaited<ReturnType<typeof renderList>>) =>
    view.calls.filter((call) => call.procedure === "deleteProvider");

  const openDelete = async (view: Awaited<ReturnType<typeof renderList>>) => {
    fireEvent.click((await view.findAllByLabelText(/^More actions for /))[0]!);
    fireEvent.click(await view.findByRole("menuitem", { name: /Delete/ }));
  };

  it("deletes the provider only after the user confirms", async () => {
    const view = await renderList({ rules: [MANAGE] });
    await openDelete(view);
    expect(deleteCalls(view)).toHaveLength(0);
    expect(view.getByText(/Its items stay, but are no longer updated from Git\./)).toBeTruthy();
    fireEvent.click(await view.findByRole("button", { name: "Delete provider" }));
    await waitFor(() =>
      expect(deleteCalls(view)).toEqual([
        { pluginId: "gitops", procedure: "deleteProvider", input: { id: "p1" } },
      ]),
    );
  });

  it("does nothing when the user cancels", async () => {
    const view = await renderList({ rules: [MANAGE] });
    await openDelete(view);
    fireEvent.click(await view.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
    expect(deleteCalls(view)).toHaveLength(0);
  });
});

describe("ProviderList: no false all-clear", () => {
  it("shows the error, not 'No providers configured', when the read fails", async () => {
    const view = await renderList({
      rules: [READ],
      listProviders: async () => {
        throw new Error("backend down");
      },
    });
    expect(await view.findByText("Could not load the providers.")).toBeTruthy();
    expect(view.queryByText("Manage Checkstack from a Git repository")).toBeNull();
  });

  it("shows the empty state only for a ready empty list", async () => {
    const view = await renderList({ rules: [READ], listProviders: async () => [] });
    expect(await view.findByText("Manage Checkstack from a Git repository")).toBeTruthy();
  });

  it("never calls the read and shows no empty state for a caller without the rule", async () => {
    const view = await renderPlugin({
      ui: <ProviderList />,
      as: guestPersona(),
      overrides: [signedOutSession],
      apis: [mockApi(GitOpsApi, { listProviders: async () => [provider] })],
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(view.calls.filter((call) => call.procedure === "listProviders")).toEqual([]);
    expect(view.queryByText("Manage Checkstack from a Git repository")).toBeNull();
    expect(view.queryByText("Could not load the providers.")).toBeNull();
  });
});

describe("ProviderList: the editor is a page", () => {
  const routed = (
    <Routes>
      <Route
        path="/"
        element={
          // The create button lives in the frame of the page.
          <SettingsPageLayout title="GitOps">
            <ProviderList />
          </SettingsPageLayout>
        }
      />
      <Route path="/settings/gitops/provider/new" element={<p>New provider page</p>} />
      <Route path="/settings/gitops/provider/:providerId" element={<p>Edit provider page</p>} />
    </Routes>
  );
  const render = ({ providers = [provider] }: { providers?: (typeof provider)[] } = {}) =>
    renderPlugin({
      ui: routed,
      as: userPersona({ rules: [READ, MANAGE] }),
      overrides: [signedOutSession],
      apis: [mockApi(GitOpsApi, { listProviders: async () => providers })],
    });

  it("has one create button, with and without providers", async () => {
    for (const providers of [[provider], []]) {
      const view = await render({ providers });
      expect(await view.findAllByRole("button", { name: /New provider/ })).toHaveLength(1);
      cleanup();
    }
  });

  it("opens the create page from New provider", async () => {
    const view = await render();
    fireEvent.click(await view.findByRole("button", { name: /New provider/ }));
    expect(await view.findByText("New provider page")).toBeTruthy();
  });

  it("opens the provider's page from Edit", async () => {
    const view = await render();
    fireEvent.click((await view.findAllByLabelText(/^Edit /))[0]!);
    expect(await view.findByText("Edit provider page")).toBeTruthy();
  });
});

describe("ProviderList: how often it syncs", () => {
  it("starts with a capital letter", async () => {
    const view = await renderList({ rules: [READ] });
    expect((await view.findAllByText("Every 5 minutes")).length).toBeGreaterThan(0);
  });
});

describe("ProviderList: a provider is listed by its name", () => {
  it("shows the configured display name, with the URL as secondary text", async () => {
    const view = await renderList({
      rules: [READ],
      listProviders: async () => [
        {
          ...provider,
          target: "https://backstage.acme.dev",
          config: { displayName: "Acme Backstage" },
        },
      ],
    });
    expect((await view.findAllByText("Acme Backstage")).length).toBeGreaterThan(0);
    expect(view.getAllByText("https://backstage.acme.dev").length).toBeGreaterThan(0);
  });
});
